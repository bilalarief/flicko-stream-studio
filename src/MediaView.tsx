import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import { localFile } from './assetClient'
import { BrowserPage } from './BrowserPage'
import { detect, playhead, defaultFullPage } from './media'
import type { MediaLayer } from './model'
import type { Status } from './protocol'
import { Social } from './providers'

export const Playback = createContext<{
  wid?: string
  token?: string
  thumbnail?: boolean
  silent?: boolean
}>({})
export const usePlayback = create<Record<string, Status>>(() => ({}))
function Content({ l }: { l: MediaLayer }) {
  const { token, wid, silent } = useContext(Playback)
  const { provider, id } = detect(l.source, l.browser)!
  const asset = l.source.startsWith('asset:')
  const local = asset && !token && !wid
  const [objectUrl, setUrl] = useState('')
  const [failed, fail] = useState(false)
  const [ended, end] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  function signal(error: string, details?: Partial<Status>) {
    fail(Boolean(error))
    const v = video.current
    const status: Status = {
      id: l.id,
      error,
      time: v?.currentTime || 0,
      duration: Number.isFinite(v?.duration) ? v!.duration : 0,
      playing: !!v && !v.paused,
      ...details,
    }
    if (token) {
      void fetch('/api/output/' + token + '/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Layercast': '1' },
        body: JSON.stringify(status),
        credentials: 'omit',
      }).catch(() => {})
    } else usePlayback.setState({ [l.id]: status })
  }
  useEffect(() => {
    if (!local) return
    let alive = true,
      url = ''
    localFile(id)
      .then((file) => {
        if (alive) {
          url = URL.createObjectURL(file)
          setUrl(url)
        }
      })
      .catch(() => signal('Local media is missing. Replace the file.'))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [local, id])
  const src = local
    ? objectUrl
    : asset
      ? '/api/' + (token ? 'output/' + token : 'w/' + wid) + '/assets/' + id
      : id
  const loadError = () => signal('Media failed to load. Check the URL, file format and access permissions.')
  useEffect(() => {
    const v = video.current
    if (!v) return
    let disposed = false
    const sync = () => {
      if (!v.readyState) return
      v.muted = !!silent || l.muted
      v.volume = l.volume / 100
      v.playbackRate = l.rate
      const duration = v.duration || Infinity
      const t = playhead(l)
      const target = l.loop ? t % duration : Math.min(t, duration)
      if (Math.abs(v.currentTime - target) > 0.25) v.currentTime = target
      end(!l.loop && target >= duration)
      if (l.playing && (l.loop || target < duration)) {
        void v
          .play()
          .then(() => {
            if (!disposed) signal('')
          })
          .catch((e) => {
            if (!disposed && e.name !== 'AbortError') signal('Playback blocked. Mute or restart the video.')
          })
      } else {
        v.pause()
        signal('')
      }
    }
    sync()
    v.addEventListener('loadedmetadata', sync)
    const interval = setInterval(() => {
      if (!v.paused) signal('')
    }, 1500)
    return () => {
      disposed = true
      clearInterval(interval)
      v.removeEventListener('loadedmetadata', sync)
    }
  }, [src, l.at, l.playing, l.muted, l.rate, l.position, l.volume, l.loop, silent])
  const style: CSSProperties = { display: 'block', width: '100%', height: '100%', objectFit: l.fit }
  if (!src) return null
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        visibility: failed || (ended && l.hideEnded) ? 'hidden' : 'visible',
      }}
    >
      {provider === 'browser' && (l.fullPage ?? defaultFullPage(l.source, l.browser)) ? (
        <BrowserPage layer={l} token={token} wid={wid} />
      ) : provider === 'browser' ? (
        <iframe
          title="Browser source"
          src={src}
          style={{ display: 'block', width: '100%', height: '100%', border: 0 }}
          sandbox={
            new URL(src).origin === location.origin ? 'allow-scripts' : 'allow-scripts allow-same-origin'
          }
          referrerPolicy="no-referrer"
          allow={silent ? "autoplay 'none'" : 'autoplay'}
          tabIndex={-1}
          onLoad={() => signal('')}
          onError={loadError}
        />
      ) : provider === 'image' ? (
        <img alt="" src={src} draggable={false} style={style} onLoad={() => signal('')} onError={loadError} />
      ) : provider === 'video' ? (
        <video
          ref={video}
          src={src}
          muted={!!silent || l.muted}
          playsInline
          preload="auto"
          loop={l.loop}
          style={style}
          onEnded={() => {
            end(true)
            signal('')
          }}
          onError={loadError}
        />
      ) : (
        <Social l={silent ? { ...l, muted: true } : l} signal={signal} />
      )}
    </div>
  )
}
export function MediaView({ l }: { l: MediaLayer }) {
  const ctx = useContext(Playback)
  const c = l.crop,
    w = 100 - c.left - c.right,
    h = 100 - c.top - c.bottom
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        overflow: 'hidden',
        position: 'relative',
        borderRadius: l.radius,
        border: l.thickness + 'px solid ' + l.stroke,
        background: l.background ? 'black' : 'transparent',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: 'scale(' + (l.flipX ? -1 : 1) + ',' + (l.flipY ? -1 : 1) + ')',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: (-100 * c.left) / w + '%',
            top: (-100 * c.top) / h + '%',
            width: 10000 / w + '%',
            height: 10000 / h + '%',
          }}
        >
          {ctx.thumbnail ? (
            <div style={{ background: '#4f446e', width: '100%', height: '100%' }} />
          ) : (
            <Content key={l.source + '-' + l.reload} l={l} />
          )}
        </div>
      </div>
    </div>
  )
}
