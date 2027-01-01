import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { current, type MinimapLayer, type Project, type Scene } from './model'
import { sampleProject } from './samples'
import type { Output, Snapshot } from './protocol'

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const supabaseEnabled = Boolean(url && anonKey)

let client: SupabaseClient | null = null
function sb(): SupabaseClient {
  if (!client) client = createClient(url, anonKey)
  return client
}

type WorkspaceRow = {
  id: string
  token: string
  draft: Project
  published: Scene | null
  hidden: boolean
  version: number
  revision: number
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function randomHexId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function toSnapshot(row: WorkspaceRow): Snapshot {
  return {
    id: row.id,
    user: { id: 'demo', name: 'Demo', role: 'owner', publish: true, upload: false },
    version: row.version,
    publishedVersion: row.revision,
    draft: row.draft,
    published: row.published,
    hidden: row.hidden,
    token: row.token,
    expires: null,
    now: Date.now(),
  }
}

function visibleScene(scene: Scene | null): Scene | null {
  if (!scene) return null
  return {
    ...scene,
    layers: scene.layers
      .filter((l) => l.visible)
      .map((l) => (l.type === 'group' ? { ...l, children: l.children.filter((c) => c.visible) } : l)),
  }
}

function toOutput(row: WorkspaceRow): Output {
  return {
    scene: row.hidden ? null : visibleScene(row.published),
    version: row.revision,
    now: Date.now(),
  }
}

export async function supabaseApi<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const client = sb()

  if (path === '/demo' || path === '/pair') {
    const project = sampleProject()
    project.name = 'IRL Stream'
    const row: WorkspaceRow = {
      id: randomHexId(),
      token: randomToken(),
      draft: project,
      published: current(project),
      hidden: false,
      version: 1,
      revision: 1,
    }
    const { error } = await client.from('workspaces').insert(row)
    if (error) throw new Error('Supabase error: ' + error.message)
    return { id: row.id } as T
  }

  const wMatch = path.match(/^\/w\/([a-f0-9-]+)(\/.*)?$/)
  if (!wMatch) throw new Error('Unsupported endpoint in Supabase mode: ' + path)
  const wid = wMatch[1]
  const sub = wMatch[2] || ''

  if (sub === '' && method === 'GET') {
    const { data, error } = await client.from('workspaces').select('*').eq('id', wid).single()
    if (error || !data) throw new Error('Workspace not found')
    return toSnapshot(data as WorkspaceRow) as T
  }

  if (sub === '/state' && method === 'POST') {
    const payload = (body || {}) as {
      mode?: 'draft' | 'publish' | 'live' | 'motion' | 'hide' | 'restore'
      project?: Project
    }
    const { data, error } = await client.from('workspaces').select('*').eq('id', wid).single()
    if (error || !data) throw new Error('Workspace not found')
    const row = data as WorkspaceRow
    const mode = payload.mode || 'draft'

    if (mode === 'motion') {
      return toSnapshot(row) as T
    }

    const next: Partial<WorkspaceRow> = { version: row.version + 1 }
    if (mode === 'hide' || mode === 'restore') {
      next.hidden = mode === 'hide'
      next.revision = row.revision + 1
    } else if (payload.project) {
      next.draft = payload.project
      if (mode === 'publish' || mode === 'live') {
        next.published = current(payload.project)
        next.revision = row.revision + 1
      }
    }

    const { data: updated, error: upErr } = await client
      .from('workspaces')
      .update({ ...next, updated_at: new Date().toISOString() })
      .eq('id', wid)
      .select('*')
      .single()
    if (upErr || !updated) throw new Error(upErr?.message || 'Failed to save workspace')
    return toSnapshot(updated as WorkspaceRow) as T
  }

  if (sub === '/token' && method === 'POST') {
    const token = randomToken()
    const { error } = await client
      .from('workspaces')
      .update({ token, updated_at: new Date().toISOString() })
      .eq('id', wid)
    if (error) throw new Error(error.message)
    return { token } as T
  }

  if (sub === '/management' && method === 'GET') {
    return {
      members: [{ id: 'demo', name: 'Demo', role: 'owner', publish: true, upload: false }],
      log: [],
      pending: [],
      assets: [],
    } as T
  }

  return {} as T
}

export function subscribeWorkspace(
  wid: string,
  callbacks: { onOpen: () => void; onChange: (version: number) => void; onPresence: (count: number) => void },
) {
  const client = sb()
  const channel = client
    .channel('flicko-w-' + wid)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'workspaces', filter: 'id=eq.' + wid },
      (payload) => {
        const row = payload.new as Partial<WorkspaceRow>
        if (typeof row.version === 'number') callbacks.onChange(row.version)
      },
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') callbacks.onOpen()
    })

  return () => {
    void client.removeChannel(channel)
  }
}

export function subscribeOutput(
  token: string,
  onOutput: (output: Output) => void,
  onRevoked: () => void,
) {
  const client = sb()
  let disposed = false

  void client
    .from('workspaces')
    .select('*')
    .eq('token', token)
    .single()
    .then(({ data, error }) => {
      if (disposed) return
      if (error || !data) {
        onRevoked()
        return
      }
      onOutput(toOutput(data as WorkspaceRow))
    })

  const channel = client
    .channel('flicko-out-' + token)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'workspaces', filter: 'token=eq.' + token },
      (payload) => {
        if (disposed) return
        onOutput(toOutput(payload.new as WorkspaceRow))
      },
    )
    .subscribe()

  return () => {
    disposed = true
    void client.removeChannel(channel)
  }
}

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

function getMinimapFromLayers(layers: Scene['layers'], targetId: string): MinimapLayer | null {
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

export async function getTrackerMinimap(token: string, layerId: string) {
  const client = sb()
  const { data, error } = await client.from('workspaces').select('*').eq('token', token).single()
  if (error || !data) throw new Error('Workspace not found')
  const row = data as WorkspaceRow
  const resolvedId = resolveMinimapId(row.draft, layerId)
  if (!resolvedId) return null
  for (const sc of row.draft.scenes) {
    const layer = getMinimapFromLayers(sc.layers, resolvedId)
    if (layer) return layer
  }
  return null
}

export async function updateTrackerPinpoints(
  token: string,
  layerId: string,
  patchData: {
    pinpoints: Array<{ id: string; name: string; lat: number; lng: number }>
    activePinpoint?: string
    destination: [number, number] | null
  },
) {
  const client = sb()
  const { data, error } = await client.from('workspaces').select('*').eq('token', token).single()
  if (error || !data) throw new Error('Workspace not found')
  const row = data as WorkspaceRow
  const resolvedId = resolveMinimapId(row.draft, layerId)
  if (!resolvedId) throw new Error('No Minimap HUD found in this workspace')

  const updateLayers = (layers: Scene['layers']): { layers: Scene['layers']; found: boolean } => {
    let found = false
    const next = layers.map((item) => {
      if (item.type === 'group') {
        const inner = updateLayers(item.children)
        if (inner.found) found = true
        return inner.found ? { ...item, children: inner.layers as typeof item.children } : item
      }
      if (item.type === 'minimapHud' && item.id === resolvedId) {
        found = true
        return {
          ...item,
          pinpoints: patchData.pinpoints,
          activePinpoint: patchData.activePinpoint,
          destination: patchData.destination,
        }
      }
      return item
    })
    return { layers: next, found }
  }

  const nextDraft: Project = {
    ...row.draft,
    scenes: row.draft.scenes.map((sc) => {
      const res = updateLayers(sc.layers)
      return res.found ? { ...sc, layers: res.layers } : sc
    }),
  }

  let nextPublished = row.published
  let nextRevision = row.revision
  if (row.published) {
    const pub = updateLayers(row.published.layers)
    if (pub.found) {
      nextPublished = { ...row.published, layers: pub.layers }
      nextRevision = row.revision + 1
    }
  }

  const { error: upErr } = await client
    .from('workspaces')
    .update({
      draft: nextDraft,
      published: nextPublished,
      version: row.version + 1,
      revision: nextRevision,
      updated_at: new Date().toISOString(),
    })
    .eq('id', row.id)
  if (upErr) throw new Error(upErr.message)
}

export async function sendTrackerLocation(
  token: string,
  layerId: string,
  gps: { lat: number; lng: number; heading?: number; speed?: number },
) {
  const client = sb()
  const { data, error } = await client.from('workspaces').select('*').eq('token', token).single()
  if (error || !data) throw new Error('Workspace not found')
  const row = data as WorkspaceRow
  const resolvedId = resolveMinimapId(row.draft, layerId)
  if (!resolvedId) throw new Error('No Minimap HUD found in this workspace')

  const updateLayers = (layers: Scene['layers']): { layers: Scene['layers']; found: boolean } => {
    let found = false
    const next = layers.map((item) => {
      if (item.type === 'group') {
        const inner = updateLayers(item.children)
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

  const nextDraft: Project = {
    ...row.draft,
    scenes: row.draft.scenes.map((sc) => {
      const res = updateLayers(sc.layers)
      return res.found ? { ...sc, layers: res.layers } : sc
    }),
  }

  let nextPublished = row.published
  let nextRevision = row.revision
  if (row.published) {
    const pub = updateLayers(row.published.layers)
    if (pub.found) {
      nextPublished = { ...row.published, layers: pub.layers }
      nextRevision = row.revision + 1
    }
  }

  const { error: upErr } = await client
    .from('workspaces')
    .update({
      draft: nextDraft,
      published: nextPublished,
      version: row.version + 1,
      revision: nextRevision,
      updated_at: new Date().toISOString(),
    })
    .eq('id', row.id)
  if (upErr) throw new Error(upErr.message)
}
