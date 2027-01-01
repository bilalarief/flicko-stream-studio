import { useEffect, useRef, useState } from 'react'
import { detect, playhead } from './media'
import type { MediaLayer } from './model'
import type { Status } from './protocol'

// Use fixed cross-origin players. Never run provider scripts in the editor origin.
type Message = {
  event?: string
  type?: string
  info?: unknown
  value?: unknown
  'twttr.embed'?: { method: string }
}
type Adapter = {
  url: (id: string) => string
  ready: (msg: Message) => boolean
  failed: (msg: Message) => boolean
  control?: (frame: Window, l: MediaLayer, position: number) => void
}
const yt = 'https://www.youtube.com'
const tk = 'https://www.tiktok.com'
function command(frame: Window, func: string, ...args: unknown[]) {
  frame.postMessage(JSON.stringify({ event: 'command', func, args, id: 1 }), yt)
}
const youtube: Adapter = {
  url: (id) =>
    yt +
    '/embed/' +
    id +
    '?enablejsapi=1&autoplay=1&mute=1&controls=0&playsinline=1&rel=0&origin=' +
    encodeURIComponent(location.origin),
  ready: (m) => m.event === 'onReady',
  failed: (m) => ['onError', 'onAutoplayBlocked'].includes(m.event || ''),
  control(frame, l, t) {
    command(frame, l.muted ? 'mute' : 'unMute')
    command(frame, 'setVolume', l.volume)
    if (l.playing || t > 0) command(frame, 'seekTo', t, true)
    command(frame, l.playing ? 'playVideo' : 'pauseVideo')
  },
}
const tiktok: Adapter = {
  url: (id) => tk + '/player/v1/' + id + '?autoplay=1&muted=1&controls=0&description=0&music_info=0',
  ready: (m) => ['onPlayerReady', 'onCurrentTime', 'onStateChange'].includes(m.type || ''),
  failed: (m) => m.type === 'onPlayerError' || m.type === 'onError',
  control(frame, l, t) {
    const post = (type: string, value?: number) =>
      frame.postMessage({ type, value, 'x-tiktok-player': true }, tk)
    post(l.muted ? 'mute' : 'unMute')
    if (l.playing || t > 0) post('seekTo', t)
    post(l.playing ? 'play' : 'pause')
  },
}
const instagram: Adapter = {
  url: (id) => 'https://www.instagram.com/' + id + '/embed/?autoplay=1&muted=1',
  ready: (m) => m.type === 'MEASURE',
  failed: (m) => m.type === 'ERROR',
}
const x: Adapter = {
  url: (id) => 'https://platform.twitter.com/embed/Tweet.html?theme=dark&dnt=true&id=' + id,
  ready: (m) => m['twttr.embed']?.method === 'twttr.private.results',
  failed: (m) => m['twttr.embed']?.method === 'twttr.private.no_results',
}
const adapters = { youtube, tiktok, instagram, x }
export function Social({
  l,
  signal,
}: {
  l: MediaLayer
  signal: (error: string, status?: Partial<Status>) => void
}) {
  const { provider, id } = detect(l.source)!
  const adapter = adapters[provider as keyof typeof adapters]
  const src = adapter.url(id),
    origin = new URL(src).origin
  const ref = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [ended, end] = useState(false)
  const latest = useRef({ l, signal })
  latest.current = { l, signal }
  useEffect(() => {
    let failed = false,
      confirmed = false,
      playing = false,
      last = 0
    const fail = () => {
      failed = true
      setReady(false)
      latest.current.signal('Embed unavailable. Check post visibility, autoplay and provider restrictions.')
    }
    const timer = setTimeout(fail, 16000)
    function receive(e: MessageEvent) {
      if (e.source !== ref.current?.contentWindow || e.origin !== origin || !e.data || failed) return
      let msg: Message
      try {
        msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (adapter.failed(msg)) {
        clearTimeout(timer)
        fail()
        return
      }
      if (!confirmed && adapter.ready(msg)) {
        clearTimeout(timer)
        confirmed = true
        setReady(true)
        latest.current.signal('')
        if (adapter === youtube)
          for (const event of ['onStateChange', 'onError', 'onAutoplayBlocked'])
            command(e.source as Window, 'addEventListener', event)
      }
      const state =
        msg.event === 'onStateChange' ? msg.info : msg.type === 'onStateChange' ? msg.value : undefined
      if (typeof state === 'number') {
        playing = state === 1
        if (state === 0) {
          const { l } = latest.current
          if (l.loop) adapter.control?.(e.source as Window, l, 0)
          else end(true)
        }
        latest.current.signal('', { playing })
      }
      const data = msg.event === 'infoDelivery' ? msg.info : msg.type === 'onCurrentTime' ? msg.value : null
      if (
        data &&
        typeof data === 'object' &&
        'currentTime' in data &&
        typeof data.currentTime === 'number' &&
        Date.now() - last > 1400
      ) {
        last = Date.now()
        latest.current.signal('', {
          playing,
          time: data.currentTime,
          duration: 'duration' in data ? Number(data.duration) || 0 : 0,
        })
      }
    }
    window.addEventListener('message', receive)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
    }
  }, [adapter, origin])
  useEffect(() => {
    end(false)
    const frame = ref.current?.contentWindow
    const layer = latest.current.l
    if (frame && ready) adapter.control?.(frame, layer, playhead(layer))
  }, [adapter, ready, l.at, l.muted, l.volume, l.playing, l.position])
  function handshake() {
    const frame = ref.current?.contentWindow
    if (!frame) return
    if (adapter === youtube) frame.postMessage(JSON.stringify({ event: 'listening', id: 1 }), yt)
    if (adapter === tiktok) frame.postMessage({ type: 'mute', 'x-tiktok-player': true }, tk)
    if (adapter === instagram) {
      setReady(true)
      latest.current.signal('')
    }
  }
  return (
    <iframe
      ref={ref}
      title={provider}
      src={src}
      onLoad={handshake}
      style={{ width: '100%', height: '100%', border: 0, opacity: ready && !(ended && l.hideEnded) ? 1 : 0 }}
      sandbox="allow-scripts allow-same-origin"
      allow="autoplay; encrypted-media"
      referrerPolicy="strict-origin"
    />
  )
}
