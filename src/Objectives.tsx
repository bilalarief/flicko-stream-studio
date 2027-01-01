import { useContext, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { activeObjective, objectiveSize, objectiveSizes, type ObjectiveLayer } from './model'
import { Playback } from './MediaView'
import { ObjectiveCompletion } from './ObjectiveCompletion'
import './objectives.css'

const rowBase: Record<ObjectiveLayer['preset'], number> = {
  Pasar: 44,
  Pita: 51,
  Tenun: 46,
}

// Keep the title and footer at the designed proportions as the list grows.
function Artwork({ l, compact, middle }: { l: ObjectiveLayer; compact: boolean; middle: number }) {
  const size = objectiveSizes[l.preset]
  const url = 'url("/objectives/' + l.preset + (compact ? '-focus' : '') + '.svg")'
  if (compact)
    return <div className="obj-art" style={{ backgroundImage: url, backgroundSize: '100% 100%' }} />
  const top = size.first - 2,
    bottom = size.height - top - 4 * size.step
  const scale = middle / (4 * size.step)
  const art: CSSProperties = { backgroundImage: url, backgroundRepeat: 'no-repeat' }
  return (
    <div className="obj-art">
      <div style={{ ...art, height: top }} />
      <div
        style={{
          ...art,
          height: middle,
          backgroundSize: '100% ' + size.height * scale + 'px',
          backgroundPosition: '0 -' + top * scale + 'px',
        }}
      />
      <div style={{ ...art, height: bottom, backgroundPosition: 'bottom' }} />
    </div>
  )
}

function Panel({
  l,
  compact = false,
  middle,
  extra = 0,
}: {
  l: ObjectiveLayer
  compact?: boolean
  middle: number
  extra?: number
}) {
  const done = l.items.filter((i) => i.done).length
  const count = l.items.length
  const [width, height] = objectiveSizes[l.preset].compact
  const fullHeight = objectiveSize(l.preset, l.items.length).h + (middle - objectiveSizes[l.preset].step * l.items.length)
  return (
    <div
      className={compact ? 'obj-small' : 'obj-full'}
      style={compact ? { width, height: height + extra } : { height: fullHeight }}
      aria-hidden
    >
      <Artwork l={l} compact={compact} middle={middle} />
      <span className="obj-count" style={{ fontSize: count >= 10 ? 17 : undefined }}>
        {done}/{count}
      </span>
      {l.preset === 'Tenun' && (
        <div className="obj-progress">
          {l.items.map((item) => (
            <span key={item.id} data-done={item.done} />
          ))}
        </div>
      )}
    </div>
  )
}

export function Objectives({ l, interactive }: { l: ObjectiveLayer; interactive: boolean }) {
  const active = activeObjective(l)
  const { thumbnail } = useContext(Playback)
  const [focused, focus] = useState(false)
  const [heights, setHeights] = useState<number[]>([])
  const rowRefs = useRef<(HTMLDivElement | null)[]>([])
  // Moving a layer and incoming updates to unrelated overlays must not restart the countdown.
  const revision = JSON.stringify([l.preset, l.items, l.activeItem, l.listCue, l.entrance?.cue])
  useLayoutEffect(() => {
    focus(false)
    if (thumbnail || !active) return
    const timer = setTimeout(() => focus(true), l.focusDelay * 1000)
    return () => clearTimeout(timer)
  }, [revision, l.focusDelay, thumbnail])

  useLayoutEffect(() => {
    if (!active) return
    const base = rowBase[l.preset]
    const measure = () => {
      const next = l.items.map((_, i) => Math.max(base, rowRefs.current[i]?.offsetHeight ?? base))
      setHeights((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next,
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    for (let i = 0; i < l.items.length; i++) {
      const el = rowRefs.current[i]
      if (el) ro.observe(el)
    }
    return () => ro.disconnect()
  }, [revision, focused, Boolean(active)])

  const { w, h } = objectiveSize(l.preset, l.items.length)
  const { first, step } = objectiveSizes[l.preset]
  const base = rowBase[l.preset]
  const gap = step - base
  const rowYs: number[] = []
  let y = first
  for (let i = 0; i < l.items.length; i++) {
    rowYs.push(y)
    y += Math.max(base, heights[i] ?? base) + gap
  }
  const middle = y - first
  const activeIndex = active ? l.items.findIndex((i) => i.id === active.id) : -1
  const focusExtra = activeIndex >= 0 ? Math.max(0, (heights[activeIndex] ?? base) - base) : 0

  return (
    <div
      className="objective-hud"
      data-interactive={interactive}
      data-preset={l.preset}
      data-state={!active ? 'complete' : focused ? 'focused' : 'expanded'}
      style={
        {
          width: w,
          height: h,
          transform: 'scale(' + l.w / w + ',' + l.h / h + ')',
          '--focus-extra': focusExtra + 'px',
        } as CSSProperties
      }
    >
      {!active ? (
        <ObjectiveCompletion key={l.listCue} preset={l.preset} count={l.items.length} thumbnail={thumbnail} />
      ) : (
        <>
          <Panel l={l} middle={middle} />
          <Panel l={l} compact middle={middle} extra={focusExtra} />
        </>
      )}
      {active &&
        l.items.map((item, i) => {
          const current = item.id === active.id
          const state = current ? 'active' : item.done ? 'done' : 'pending'
          const hidden = focused && !current
          const text = item.text.trim() || 'Objective ' + (i + 1)
          return (
            <div
              key={item.id}
              ref={(el) => {
                rowRefs.current[i] = el
              }}
              className="obj-row"
              data-status={state}
              data-current={current}
              aria-hidden={hidden}
              style={{ '--row-y': rowYs[i] + 'px' } as CSSProperties}
            >
              <div className="obj-tile">
                {item.done ? (
                  <Check />
                ) : current ? (
                  focused ? (
                    <img className="obj-wayang" src={'/objectives/' + l.preset + '-wayang.svg'} alt="" />
                  ) : (
                    <ArrowRight />
                  )
                ) : (
                  <span />
                )}
              </div>
              <span className="obj-label" title={text}>
                {text}
              </span>
              {l.preset === 'Pita' && <span className="obj-perf" aria-hidden />}
              {l.preset === 'Tenun' && (
                <span className="obj-number" aria-hidden>
                  {current ? <span /> : String(i + 1).padStart(2, '0')}
                </span>
              )}
            </div>
          )
        })}
    </div>
  )
}
