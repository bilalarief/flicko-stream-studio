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

type Req = { query?: Record<string, string | string[] | undefined> }
type Res = {
  setHeader: (k: string, v: string) => void
  status: (code: number) => { json: (body: unknown) => void }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  const qParam = req.query?.q
  const raw = String(Array.isArray(qParam) ? qParam[0] : qParam || '')
    .trim()
    .slice(0, 200)
  if (!raw) {
    res.status(400).json({ error: 'Enter a YouTube @handle, channel URL, or channel ID' })
    return
  }
  const key = raw.toLowerCase()
  const cached = ytCache.get(key)
  if (cached && Date.now() - cached.at < 2000) {
    res.status(200).json(cached.data)
    return
  }

  try {
    const resolved = await resolveYouTubeChannel(raw)
    const data: { name: string; avatar: string; count: number | null; channelId?: string } = {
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
        // Fallback to YouTube HTML values
      }
    }
    ytCache.set(key, { at: Date.now(), data })
    res.status(200).json(data)
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : 'Unable to fetch YouTube channel' })
  }
}
