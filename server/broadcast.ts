import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import {
  actor,
  activity,
  db,
  document,
  one,
  requireThat,
  source,
  type Actor,
  type Document,
} from './database'
import { change, motion, render, report, watch } from './streams'
import { validateAssets } from './assets'
import { current, projectSchema, type Project, type Scene } from '../src/model'
import type { Snapshot } from '../src/protocol'
import { mediaIn, publishedScene } from '../src/media'

export const broadcast = Router()
function snapshot(a: Actor, d: Document): Snapshot {
  return {
    id: a.id,
    user: a.user,
    version: d.version,
    publishedVersion: d.revision,
    hidden: d.hidden,
    token: a.user.role === 'owner' ? a.token : undefined,
    expires: a.expires,
    draft: d.draft,
    published: d.published,
    now: Date.now(),
  }
}
broadcast.get('/w/:wid', async (req, res) => {
  res.json(
    await db.transaction(async (tx) => {
      const a = await actor(tx, req, String(req.params.wid))
      return snapshot(a, await document(tx, a.id))
    }),
  )
})
broadcast.get('/w/:wid/events', async (req, res) => {
  await db.transaction(async (tx) => {
    const a = await actor(tx, req, String(req.params.wid))
    const session = await one<{ expires: number }>(tx, 'select expires from sessions where sid=$1', [a.sid])
    watch(res, a, await document(tx, a.id), session!.expires)
  })
})
broadcast.get('/output/:token', async (req, res) => {
  await db.transaction(async (tx) => {
    const w = await source(tx, String(req.params.token))
    render(res, w, await document(tx, w.id))
  })
})
broadcast.post('/output/:token/status', rateLimit({ windowMs: 60000, limit: 1200 }), async (req, res) => {
  const status = z
    .object({
      id: z.string().max(80),
      error: z.string().max(180),
      time: z.number().nonnegative(),
      duration: z.number().nonnegative(),
      playing: z.boolean(),
    })
    .parse(req.body)
  const wid = await db.transaction(async (tx) => {
    const w = await source(tx, String(req.params.token)),
      d = await document(tx, w.id)
    requireThat(!d.hidden && d.published && mediaIn(d.published).some((m) => m.id === status.id))
    return w.id
  })
  report(wid, status)
  res.status(204).end()
})
function findMinimapInLayers(layers: Scene['layers'], targetId?: string): string | null {
  for (const item of layers) {
    if (item.type === 'group') {
      const hit = findMinimapInLayers(item.children, targetId)
      if (hit) return hit
    } else if (item.type === 'minimapHud' && (!targetId || item.id === targetId)) {
      return item.id
    }
  }
  return null
}
function resolveMinimapId(project: Project, requestedId: string): string | null {
  for (const sc of project.scenes) {
    const exact = findMinimapInLayers(sc.layers, requestedId)
    if (exact) return exact
  }
  const activeHit = findMinimapInLayers(current(project).layers)
  if (activeHit) return activeHit
  for (const sc of project.scenes) {
    const anyHit = findMinimapInLayers(sc.layers)
    if (anyHit) return anyHit
  }
  return null
}
function getMinimapFromLayers(layers: Scene['layers'], targetId: string): Extract<Scene['layers'][number], { type: 'minimapHud' }> | null {
  for (const item of layers) {
    if (item.type === 'group') {
      const hit = getMinimapFromLayers(item.children, targetId)
      if (hit) return hit
    } else if (item.type === 'minimapHud' && item.id === targetId) {
      return item
    }
  }
  return null
}
broadcast.get('/tracker/:token/:layerId', rateLimit({ windowMs: 60000, limit: 120 }), async (req, res) => {
  const layerId = String(req.params.layerId)
  const result = await db.transaction(async (tx) => {
    const w = await source(tx, String(req.params.token)),
      d = await document(tx, w.id)
    const resolvedId = resolveMinimapId(d.draft, layerId)
    if (!resolvedId) return null
    for (const sc of d.draft.scenes) {
      const layer = getMinimapFromLayers(sc.layers, resolvedId)
      if (layer) return layer
    }
    return null
  })
  requireThat(result, 404, 'No Minimap HUD found in this workspace')
  res.json(result)
})
const trackerPinpointsBody = z.object({
  pinpoints: z
    .array(
      z.object({
        id: z.string().regex(/^[\w-]{1,80}$/),
        name: z.string().min(1).max(80),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }),
    )
    .max(30),
  activePinpoint: z.string().regex(/^[\w-]{1,80}$/).optional(),
  destination: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).nullable(),
})
broadcast.post(
  '/tracker/:token/:layerId/pinpoints',
  rateLimit({ windowMs: 60000, limit: 120 }),
  async (req, res) => {
    const body = trackerPinpointsBody.parse(req.body)
    const layerId = String(req.params.layerId)
    const updated = await db.transaction(async (tx) => {
      const w = await source(tx, String(req.params.token)),
        d = await document(tx, w.id)
      const resolvedId = resolveMinimapId(d.draft, layerId)
      requireThat(resolvedId, 404, 'No Minimap HUD found in this workspace')
      const updateLayer = (layers: Scene['layers']): { layers: Scene['layers']; found: boolean } => {
        let found = false
        const next = layers.map((item) => {
          if (item.type === 'group') {
            const inner = updateLayer(item.children)
            if (inner.found) found = true
            return inner.found ? { ...item, children: inner.layers as typeof item.children } : item
          }
          if (item.type === 'minimapHud' && item.id === resolvedId) {
            found = true
            return {
              ...item,
              pinpoints: body.pinpoints,
              activePinpoint: body.activePinpoint,
              destination: body.destination,
            }
          }
          return item
        })
        return { layers: next, found }
      }
      d.draft = {
        ...d.draft,
        scenes: d.draft.scenes.map((sc) => {
          const r = updateLayer(sc.layers)
          return r.found ? { ...sc, layers: r.layers } : sc
        }),
      }
      let liveUpdated = false
      if (d.published) {
        const pub = updateLayer(d.published.layers)
        if (pub.found) {
          d.published = { ...d.published, layers: pub.layers }
          liveUpdated = true
        }
      }
      d.version++
      if (liveUpdated) d.revision++
      await tx.query(
        'update documents set draft=$1,published=$2,version=$3,revision=$4,updated=now() where wid=$5',
        [d.draft, d.published, d.version, d.revision, w.id],
      )
      return { wid: w.id, d, liveUpdated }
    })
    change(updated.wid, updated.d, updated.liveUpdated)
    res.status(204).end()
  },
)
broadcast.post(
  '/tracker/:token/:layerId',
  rateLimit({ windowMs: 60000, limit: 600 }),
  async (req, res) => {
    const gps = z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        heading: z.number().min(0).max(360).optional(),
        speed: z.number().min(-10).max(100).optional(),
      })
      .parse(req.body)
    const layerId = String(req.params.layerId)
    const updated = await db.transaction(async (tx) => {
      const w = await source(tx, String(req.params.token)),
        d = await document(tx, w.id)
      const resolvedId = resolveMinimapId(d.draft, layerId)
      requireThat(resolvedId, 404, 'No Minimap HUD found in this workspace')
      const updateLayer = (layers: Scene['layers']): { layers: Scene['layers']; found: boolean } => {
        let found = false
        const next = layers.map((item) => {
          if (item.type === 'group') {
            const inner = updateLayer(item.children)
            if (inner.found) found = true
            return inner.found ? { ...item, children: inner.layers as typeof item.children } : item
          }
          if (item.type === 'minimapHud' && item.id === resolvedId) {
            found = true
            const arrived = item.destination
              ? Math.hypot(
                  (item.destination[0] - gps.lng) * Math.cos((gps.lat * Math.PI) / 180),
                  item.destination[1] - gps.lat,
                ) *
                  111320 <
                30
              : false
            return {
              ...item,
              lat: gps.lat,
              lng: gps.lng,
              heading: gps.heading ?? item.heading,
              speed: gps.speed ?? item.speed,
              ...(arrived ? { destination: null, activePinpoint: undefined } : {}),
            }
          }
          return item
        })
        return { layers: next, found }
      }
      d.draft = {
        ...d.draft,
        scenes: d.draft.scenes.map((sc) => {
          const r = updateLayer(sc.layers)
          return r.found ? { ...sc, layers: r.layers } : sc
        }),
      }
      let liveUpdated = false
      if (d.published) {
        const pub = updateLayer(d.published.layers)
        if (pub.found) {
          d.published = { ...d.published, layers: pub.layers }
          liveUpdated = true
        }
      }
      d.version++
      if (liveUpdated) d.revision++
      await tx.query(
        'update documents set draft=$1,published=$2,version=$3,revision=$4,updated=now() where wid=$5',
        [d.draft, d.published, d.version, d.revision, w.id],
      )
      return { wid: w.id, d, liveUpdated }
    })
    change(updated.wid, updated.d, updated.liveUpdated)
    res.status(204).end()
  },
)

const ytCache = new Map<
  string,
  { at: number; data: { name: string; avatar: string; count: number | null; channelId?: string } }
>()
const ytChannelCache = new Map<
  string,
  { at: number; channelId: string; fallback: { name: string; avatar: string; count: number | null } }
>()
function parseSubCount(text: string): number | null {
  const m = text.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i)
  if (!m) return null
  const n = parseFloat(m[1])
  if (!Number.isFinite(n)) return null
  const mult =
    m[2]?.toUpperCase() === 'B'
      ? 1e9
      : m[2]?.toUpperCase() === 'M'
        ? 1e6
        : m[2]?.toUpperCase() === 'K'
          ? 1e3
          : 1
  return Math.round(n * mult)
}
async function resolveYouTubeChannel(raw: string) {
  const key = raw.toLowerCase()
  const cached = ytChannelCache.get(key)
  if (cached && Date.now() - cached.at < 3600000) return cached

  const directId =
    raw.match(/^(UC[\w-]{20,26})$/)?.[1] ||
    raw.match(/youtube\.com\/channel\/(UC[\w-]{20,26})/i)?.[1]
  if (directId) {
    const entry = {
      at: Date.now(),
      channelId: directId,
      fallback: { name: directId, avatar: '', count: null as number | null },
    }
    ytChannelCache.set(key, entry)
    return entry
  }

  const targetUrl = /^https:\/\/(www\.|m\.)?youtube\.com\//i.test(raw)
    ? raw
    : 'https://www.youtube.com/' + (raw.startsWith('@') ? raw : '@' + raw.replace(/^\/+/, ''))
  const resp = await fetch(targetUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!resp.ok) throw new Error('YouTube returned ' + resp.status)
  const html = await resp.text()
  const channelId =
    html.match(/"externalId":"(UC[\w-]{20,26})"/)?.[1] ||
    html.match(/"browseId":"(UC[\w-]{20,26})"/)?.[1] ||
    html.match(/<meta itemprop="identifier" content="(UC[\w-]{20,26})"/)?.[1] ||
    html.match(/"channelId":"(UC[\w-]{20,26})"/)?.[1] ||
    ''
  const avatar =
    html.match(/"avatar":\{"thumbnails":\[\{"url":"(https:\/\/yt3\.googleusercontent\.com\/[^"]+)"/)?.[1] ||
    html.match(/<meta property="og:image" content="(https:\/\/yt3\.googleusercontent\.com\/[^"]+)"/)?.[1] ||
    ''
  const name =
    html.match(/<meta property="og:title" content="([^"]+)"/)?.[1] ||
    raw.replace(/^https?:\/\/[^/]+\//, '')
  const subMatch =
    html.match(/"subscriberCountText":\{"(?:accessibility":\{[^}]+\},)?"simpleText":"([^"]+)"/)?.[1] ||
    html.match(/"content":"([\d.,]+\s*[KMB]?\s*subscribers)"/i)?.[1] ||
    ''
  const count = subMatch ? parseSubCount(subMatch) : null
  const entry = { at: Date.now(), channelId, fallback: { name, avatar, count } }
  if (channelId) ytChannelCache.set(key, entry)
  return entry
}
broadcast.get('/youtube-subs', rateLimit({ windowMs: 60000, limit: 300 }), async (req, res) => {
  const raw = String(req.query.q || '').trim().slice(0, 200)
  requireThat(raw.length > 0, 400, 'Enter a YouTube @handle, channel URL, or channel ID')
  const key = raw.toLowerCase()
  const cached = ytCache.get(key)
  if (cached && Date.now() - cached.at < 2000) {
    res.json(cached.data)
    return
  }

  try {
    const resolved = await resolveYouTubeChannel(raw)
    let data: { name: string; avatar: string; count: number | null; channelId?: string } = {
      ...resolved.fallback,
      channelId: resolved.channelId || undefined,
    }
    if (resolved.channelId) {
      try {
        const liveResp = await fetch(
          'https://mixerno.space/api/youtube-channel-counter/user/' + resolved.channelId,
          {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(5000),
          },
        )
        if (liveResp.ok) {
          const json = (await liveResp.json()) as {
            counts?: Array<{ value: string; count: number }>
            user?: Array<{ value: string; count: string }>
          }
          const subs = json.counts?.find((c) => c.value === 'subscribers')?.count
          const name = json.user?.find((u) => u.value === 'name')?.count
          const pfp = json.user?.find((u) => u.value === 'pfp')?.count
          if (typeof subs === 'number' && Number.isFinite(subs)) data.count = Math.round(subs)
          if (name) data.name = name
          if (pfp) data.avatar = pfp
        }
      } catch {
        // Fall back to resolved YouTube HTML values if live counter API is briefly unreachable.
      }
    }
    ytCache.set(key, { at: Date.now(), data })
    res.json(data)
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : 'Unable to fetch YouTube channel' })
  }
})
const structure = (p: Project) => [p.name, ...p.scenes.map((s) => [s.id, s.name])]
function validate(a: Actor, d: Document, p: Project) {
  requireThat(a.user.role !== 'viewer')
  if (a.user.role !== 'owner')
    requireThat(
      isDeepStrictEqual(structure(p), structure(d.draft)),
      403,
      'Only owners can change scenes or workspace settings',
    )
  const total = p.scenes
    .flatMap((s) => s.layers)
    .reduce((n, l) => n + (l.type === 'group' ? l.children.length : 1), 0)
  requireThat(
    total <= (a.expires ? 80 : 2000) &&
      p.scenes.length <= (a.expires ? 8 : 100) &&
      JSON.stringify(p).length <= (a.expires ? 200000 : 2500000),
    413,
    'Project limit reached',
  )
}
function describe(before: Project, after: Project) {
  if (!isDeepStrictEqual(structure(before), structure(after))) return ['Manage scenes', current(after).name]
  for (const s of after.scenes) {
    const old = before.scenes.find((c) => c.id === s.id)
    if (!old || isDeepStrictEqual(old, s)) continue
    const gone = old.layers.find((l) => !s.layers.some((v) => v.id === l.id))
    if (gone) return ['Remove layer', gone.name]
    const layer = s.layers.find(
      (l) =>
        !isDeepStrictEqual(
          l,
          old.layers.find((v) => v.id === l.id),
        ),
    )
    if (!layer) return ['Reorder layers', s.name]
    const prev = old.layers.find((l) => l.id === layer.id)
    return [
      !prev
        ? 'Add layer'
        : prev.visible !== layer.visible
          ? layer.visible
            ? 'Show'
            : 'Hide'
          : prev.locked !== layer.locked
            ? 'Change lock'
            : 'Edit layer',
      layer.name,
    ]
  }
  return ['Switch scene', current(after).name]
}
function moveOnly(scene: Scene, proposed: Scene) {
  const all = proposed.layers.flatMap((l) => (l.type === 'group' ? l.children : [l]))
  const next = structuredClone(scene)
  for (const l of next.layers.flatMap((l) => (l.type === 'group' ? l.children : [l]))) {
    const m = all.find((v) => v.id === l.id)
    if (!m || m.type !== l.type) continue
    const { x, y, w, h, rotation } = m
    Object.assign(l, { x, y, w, h, rotation })
    if (l.type === 'text' && m.type === 'text') l.size = m.size
  }
  return next
}
broadcast.post(
  '/w/:wid/state',
  rateLimit({ windowMs: 60000, limit: 1200, skip: (req) => req.body?.mode === 'hide' }),
  async (req, res) => {
    const { mode, version, client } = z
      .object({
        mode: z.enum(['draft', 'publish', 'live', 'hide', 'restore', 'motion']),
        version: z.number().int(),
        client: z.string().max(80),
      })
      .parse(req.body)
    const emergency = mode === 'hide' || mode === 'restore'
    const result = await db.transaction(async (tx) => {
      const a = await actor(tx, req, String(req.params.wid))
      requireThat(a.user.role !== 'viewer' && (mode === 'draft' || mode === 'hide' || a.user.publish))
      const d = await document(tx, a.id)
      requireThat(
        mode === 'hide' || version === d.version,
        409,
        'Another editor saved first. Reload the shared draft to continue.',
      )
      if (emergency) d.hidden = mode === 'hide'
      else {
        const p = projectSchema.parse(req.body.project)
        validate(a, d, p)
        if (mode === 'motion') {
          if (!d.hidden && d.published && d.published.id === p.active)
            motion(a.id, d, moveOnly(d.published, current(p)))
          return null
        }
        await validateAssets(tx, p)
        const [action, target] = describe(d.draft, p)
        d.draft = p
        if (mode !== 'draft') {
          d.published = publishedScene(current(p), d.published)
          // Playback timestamps are authoritative when a clip first goes on air.
          const started = mediaIn(d.published)
          for (const media of mediaIn(current(p))) {
            const live = started.find((l) => l.id === media.id)!
            media.at = live.at
            media.playing = live.playing
          }
          await activity(
            tx,
            a,
            mode === 'live' ? 'Live • ' + action : 'Publish',
            mode === 'live' ? target : d.published.name,
          )
        } else await activity(tx, a, action, target)
      }
      if (emergency) await activity(tx, a, mode === 'hide' ? 'Emergency hide' : 'Restore output')
      d.version++
      if (mode !== 'draft') d.revision++
      await tx.query(
        'update documents set draft=$1,published=$2,hidden=$3,version=$4,revision=$5,updated=now() where wid=$6',
        [d.draft, d.published, d.hidden, d.version, d.revision, a.id],
      )
      return { d, a }
    })
    if (!result) {
      res.status(204).end()
      return
    }
    change(result.a.id, result.d, mode !== 'draft', client)
    res.json(snapshot(result.a, result.d))
  },
)
