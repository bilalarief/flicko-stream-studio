import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { subCountDimensions, type SubCountLayer } from './model'
import { Playback } from './MediaView'
import './subCount.css'

const WHEEL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const HAS_PATTERN_SVG = new Set([
  'pasar-bold-standard',
  'pasar-bold-compact',
  'pasar-calm-standard',
])

function initials(channel: string) {
  const clean = channel
    .replace(/^https?:\/\/(www\.)?youtube\.com\/(channel\/|c\/|user\/|@)?/i, '')
    .replace(/^@/, '')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
  if (!clean) return 'YT'
  const parts = clean.split(/[\s_-]+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return clean.slice(0, 2).toUpperCase()
}

function RollingDigit({
  digit,
  direction,
  animate,
}: {
  digit: number
  direction: 1 | -1
  animate: boolean
}) {
  const [slot, setSlot] = useState(digit)
  const [instant, setInstant] = useState(true)
  const prevRef = useRef(digit)

  useLayoutEffect(() => {
    const prev = prevRef.current
    prevRef.current = digit
    if (prev === digit) return
    if (!animate) {
      setInstant(true)
      setSlot(digit)
      return
    }
    if (direction >= 0) {
      // Rolling forward (counting up): 9 -> 0 rolls to slot 10, then resets on transitionend
      const target = digit < prev ? digit + 10 : digit
      setInstant(false)
      setSlot(target)
    } else {
      // Rolling backward (counting down): 0 -> 9 snaps to 10 then rolls to 9
      if (digit > prev) {
        setInstant(true)
        setSlot(prev + 10)
        const raf = requestAnimationFrame(() => {
          setInstant(false)
          setSlot(digit)
        })
        return () => cancelAnimationFrame(raf)
      }
      setInstant(false)
      setSlot(digit)
    }
  }, [digit, direction, animate])

  return (
    <span className="sc-digit-viewport" aria-hidden="true">
      <span
        className="sc-digit-wheel"
        style={{
          transform: `translateY(-${slot * 5}%)`,
          transition: instant ? 'none' : undefined,
        }}
        onTransitionEnd={() => {
          if (slot >= 10) {
            setInstant(true)
            setSlot(slot - 10)
          }
        }}
      >
        {WHEEL.map((n, i) => (
          <span key={i} className="sc-digit-cell">
            {n}
          </span>
        ))}
      </span>
    </span>
  )
}

function RollingNumber({ value, animate }: { value: number; animate: boolean }) {
  const prevRef = useRef(value)
  const dirRef = useRef<1 | -1>(1)
  if (value !== prevRef.current) {
    dirRef.current = value > prevRef.current ? 1 : -1
    prevRef.current = value
  }
  const formatted = Math.abs(value).toLocaleString('en-US')
  const chars = formatted.split('')

  return (
    <span className="sc-rolling" aria-label={formatted}>
      {chars.map((ch, idx) => {
        const rightIndex = chars.length - 1 - idx
        if (ch >= '0' && ch <= '9') {
          return (
            <RollingDigit
              key={`d-${rightIndex}`}
              digit={Number(ch)}
              direction={dirRef.current}
              animate={animate}
            />
          )
        }
        return (
          <span key={`s-${rightIndex}`} className="sc-sep" aria-hidden="true">
            {ch}
          </span>
        )
      })}
    </span>
  )
}

export function SubCount({ l }: { l: SubCountLayer }) {
  const playback = useContext(Playback)
  const thumbnail = !!playback?.thumbnail
  const [liveCount, setLiveCount] = useState<number | null>(null)
  const [liveAvatar, setLiveAvatar] = useState<string | null>(null)
  const [dummyDelta, setDummyDelta] = useState(0)
  const [avatarError, setAvatarError] = useState(false)
  const baselineRef = useRef<number | null>(null)

  useEffect(() => {
    setAvatarError(false)
  }, [l.avatar, liveAvatar])

  useEffect(() => {
    setDummyDelta(0)
    if (thumbnail || l.mode !== 'dummy' || !l.simulate) return
    const id = window.setInterval(() => {
      setDummyDelta((d) => d + (Math.random() < 0.7 ? 1 : 2))
    }, 2400)
    return () => window.clearInterval(id)
  }, [thumbnail, l.mode, l.simulate, l.count])

  useEffect(() => {
    if (thumbnail || l.mode !== 'live' || !l.channel.trim()) {
      setLiveCount(null)
      setLiveAvatar(null)
      baselineRef.current = null
      return
    }
    let alive = true
    const fetchLive = async () => {
      try {
        const res = await fetch('/api/youtube-subs?q=' + encodeURIComponent(l.channel.trim()))
        if (!res.ok) return
        const data = (await res.json()) as { count?: number | null; avatar?: string | null }
        if (!alive) return
        if (typeof data.count === 'number') {
          if (baselineRef.current === null) baselineRef.current = data.count
          setLiveCount(data.count)
        }
        if (data.avatar) setLiveAvatar(data.avatar)
      } catch {
        // Keep last known count on transient network failure.
      }
    }
    void fetchLive()
    const id = window.setInterval(fetchLive, 3000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [thumbnail, l.mode, l.channel])

  const base = subCountDimensions(l.preset, l.tone, l.size)
  const slug = `${l.preset.toLowerCase()}-${l.tone}-${l.size}`
  const hasPatternSvg = HAS_PATTERN_SVG.has(slug)
  const isStub =
    (l.preset === 'Pita' && l.size === 'standard') ||
    (l.preset === 'Pita' && l.tone === 'calm' && l.size === 'compact')

  const count =
    l.mode === 'live' && liveCount !== null ? liveCount : l.count + (l.mode === 'dummy' ? dummyDelta : 0)
  const syncedBaseline =
    l.mode === 'live' && liveCount !== null
      ? Math.abs(liveCount - l.count) < Math.max(500000, liveCount * 0.2)
        ? l.count
        : (baselineRef.current ?? liveCount)
      : l.count
  const gain =
    l.mode === 'live'
      ? liveCount !== null
        ? liveCount - syncedBaseline
        : 0
      : l.gain + dummyDelta
  const avatarSrc = (l.mode === 'live' && liveAvatar) || l.avatar || ''
  const showImage = !!avatarSrc && !avatarError
  const gainPrefix = gain < 0 ? '▼ -' : '▲ +'

  const avatarEl = (
    <div className="sc-avatar-wrap">
      <div className="sc-avatar">
        {showImage ? (
          <img
            src={avatarSrc}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setAvatarError(true)}
          />
        ) : (
          <span>{initials(l.channel)}</span>
        )}
      </div>
      <span className="sc-yt-badge" aria-hidden="true">
        <svg viewBox="0 0 16 12" fill="none">
          <path d="M6.2 3.1v5.8L11.4 6 6.2 3.1Z" fill="currentColor" />
        </svg>
      </span>
    </div>
  )

  const metricsEl = (
    <div className="sc-metrics">
      <div className="sc-count">
        <RollingNumber value={count} animate={!thumbnail} />
      </div>
      <div className="sc-gain" data-negative={gain < 0 ? 'true' : undefined}>
        <span>{gainPrefix}</span>
        <RollingNumber value={gain} animate={!thumbnail} />
      </div>
    </div>
  )

  return (
    <div
      className="sc-hud"
      data-preset={l.preset}
      data-tone={l.tone}
      data-size={l.size}
      data-stub={isStub ? 'true' : undefined}
      data-static={thumbnail ? 'true' : undefined}
      style={{
        width: base.w,
        height: base.h,
        transform:
          l.w === base.w && l.h === base.h ? undefined : `scale(${l.w / base.w}, ${l.h / base.h})`,
      }}
    >
      <img className="sc-art" src={`/subcount/${slug}.svg`} alt="" draggable={false} />
      {hasPatternSvg ? (
        <div className="sc-pattern-clip" aria-hidden="true">
          <img
            className="sc-pattern-img"
            src={`/subcount/${slug}-pattern.svg`}
            alt=""
            draggable={false}
          />
        </div>
      ) : (
        <div className="sc-ambient-clip" aria-hidden="true">
          <div className="sc-ambient-parallax" />
        </div>
      )}
      {isStub ? (
        <>
          <div className="sc-stub-avatar">{avatarEl}</div>
          <div className="sc-stub-metrics">{metricsEl}</div>
        </>
      ) : (
        <div className="sc-content">
          {avatarEl}
          {metricsEl}
        </div>
      )}
    </div>
  )
}
