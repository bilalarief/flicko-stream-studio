import { basic, type MediaLayer, type Scene } from './model'
import { detect } from './mediaSchema'
export { detect, formats } from './mediaSchema'
export let offset = 0
export function clock(server: number) {
  offset = server - Date.now()
}
export const now = () => Date.now() + offset
export function playhead(l: MediaLayer) {
  return l.position + (l.playing && l.at ? (Math.max(0, now() - l.at) * l.rate) / 1000 : 0)
}
export function command(l: MediaLayer, changes: Partial<MediaLayer>): Partial<MediaLayer> {
  return { position: playhead(l), at: now(), ...changes }
}
export function defaultFullPage(source: string, browser = false) {
  return (
    detect(source, browser)?.provider === 'browser' &&
    (browser || /^(?:https:\/\/)(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)(?:[/?#]|$)/i.test(source))
  )
}
export function makeMedia(source: string, name?: string, browser = false): MediaLayer {
  const info = detect(source, browser)
  if (!info) throw Error('Use a public HTTPS URL.')
  const isShort = info.provider === 'youtube' && /\/shorts\//i.test(source)
  const socialVideo = ['youtube', 'tiktok', 'instagram'].includes(info.provider)
  const portrait = isShort || ['tiktok', 'instagram', 'x'].includes(info.provider)
  const w = portrait ? 540 : 960,
    h = portrait ? 900 : 540
  const label = isShort
    ? 'YOUTUBE SHORTS'
    : info.provider === 'instagram'
      ? 'IG REELS'
      : info.provider.toUpperCase()
  return {
    ...basic(name?.slice(0, 120) || label),
    type: 'media',
    source,
    browser,
    w,
    h,
    x: (1920 - w) / 2,
    y: (1080 - h) / 2,
    ratio: info.provider !== 'browser',
    fit: 'contain',
    flipX: false,
    flipY: false,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    background: false,
    radius: 0,
    stroke: '#ffffff',
    thickness: 0,
    playing: socialVideo,
    autoplay: socialVideo,
    hideEnded: false,
    loop: false,
    muted: true,
    volume: 80,
    rate: 1,
    at: socialVideo ? now() : 0,
    position: 0,
    reload: 0,
  }
}
export function mediaIn(scene: Scene): MediaLayer[] {
  return scene.layers
    .flatMap((l) => (l.type === 'group' ? l.children : [l]))
    .filter((l) => l.type === 'media')
}
export function publishedScene(scene: Scene, previous: Scene | null) {
  const next = structuredClone(scene)
  const old = previous ? mediaIn(previous) : []
  for (const l of mediaIn(next)) {
    const before = old.find(
      (m) => m.id === l.id && m.source === l.source && m.reload === l.reload && m.visible,
    )
    if (!before && (l.playing || l.autoplay)) {
      l.playing = true
      l.at = now()
    } else if (before && l.at === 0 && l.autoplay) {
      l.at = before.at
      l.playing = before.playing
    }
  }
  return next
}
