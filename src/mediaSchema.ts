import { z } from 'zod'

export const formats = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
type Source = {
  provider: 'browser' | 'image' | 'video' | 'youtube' | 'tiktok' | 'instagram' | 'x'
  id: string
}
export function detect(raw: string, browser = false): Source | null {
  if (/^asset:[a-f0-9-]{36}:(image|video)$/.test(raw)) {
    const [, id, type] = raw.split(':')
    return { provider: type === 'video' ? 'video' : 'image', id }
  }
  if (raw === '/sample.png' || raw === '/sample.webm')
    return { provider: raw.endsWith('png') ? 'image' : 'video', id: raw }
  try {
    const u = new URL(raw)
    const host = u.hostname.replace(/\.$/, '').replace(/^(www|m|mobile)\./, '')
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !host.includes('.') ||
      /(^|\.)(local|localhost|internal|home|lan|test|invalid|onion)$|^\d+\.\d+\.\d+\.\d+$/.test(host)
    )
      return null
    const page: Source = { provider: 'browser', id: u.href }
    if (browser) return page
    const path = u.pathname
    if (['youtu.be', 'youtube.com', 'youtube-nocookie.com'].includes(host)) {
      const id =
        host === 'youtu.be'
          ? path.slice(1)
          : path === '/watch'
            ? u.searchParams.get('v')
            : path.match(/^\/(shorts|embed|live)\/([\w-]+)/)?.[2]
      return id && /^[\w-]{11}$/.test(id) ? { provider: 'youtube', id } : page
    }
    if (host === 'tiktok.com') {
      const id = path.match(/^\/@[^/]+\/video\/(\d{8,25})\/?$/)?.[1]
      return id ? { provider: 'tiktok', id } : page
    }
    if (host === 'instagram.com') {
      const m = path.match(/^\/(p|reels?|tv)\/([\w-]{3,64})\/?$/)
      return m ? { provider: 'instagram', id: (m[1] === 'reels' ? 'reel' : m[1]) + '/' + m[2] } : page
    }
    if (['x.com', 'twitter.com'].includes(host)) {
      const id = path.match(/^\/(?:\w+|i\/web)\/status\/(\d{1,24})(?:\/video\/\d+)?\/?$/)?.[1]
      return id ? { provider: 'x', id } : page
    }
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return { provider: 'image', id: u.href }
    if (/\.(mp4|webm)$/i.test(path)) return { provider: 'video', id: u.href }
    return page
  } catch {
    return null
  }
}
const crop = z.number().min(0).max(49)
export const mediaFields = {
  type: z.literal('media'),
  source: z
    .string()
    .max(2048)
    .refine((v) => !!detect(v)),
  browser: z.boolean().optional(),
  fullPage: z.boolean().optional(),
  fit: z.enum(['contain', 'cover', 'fill']),
  flipX: z.boolean(),
  flipY: z.boolean(),
  crop: z.object({ top: crop, left: crop, bottom: crop, right: crop }),
  background: z.boolean(),
  radius: z.number().min(0).max(10000),
  stroke: z.string().regex(/^#[A-Fa-f0-9]{6}$/),
  thickness: z.number().min(0).max(500),
  playing: z.boolean(),
  muted: z.boolean(),
  loop: z.boolean(),
  autoplay: z.boolean(),
  hideEnded: z.boolean(),
  volume: z.number().min(0).max(100),
  rate: z.number().min(0.25).max(4),
  position: z.number().min(0).max(864000),
  at: z.number().nonnegative(),
  reload: z.number().int().nonnegative(),
}
