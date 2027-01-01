import { Objectives } from './Objectives'
import { Minimap } from './Minimap'
import { SubCount } from './SubCount'
import { memo, useLayoutEffect, useState, type CSSProperties } from 'react'
import {
  WIDTH,
  HEIGHT,
  current,
  fonts,
  type TextLayer,
  type ShapeLayer,
  type Layer,
  type Scene,
} from './model'
import { Reveal } from './Reveal'
import { editText } from './editText'
import { endEdit } from './store'
import { visibleBox } from './geometry'
import { read } from './storage'
import { MediaView, Playback } from './MediaView'

const alpha = (hex: string, pct: number) =>
  hex +
  Math.round(pct * 2.55)
    .toString(16)
    .padStart(2, '0')
function ShapeContent({ l }: { l: ShapeLayer }) {
  const { w, h } = l,
    t = Math.min(l.thickness, w, h)
  const ellipse = l.kind === 'Circle' || l.kind === 'Ellipse'
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      <g
        fill={l.fill}
        fillOpacity={l.fillOpacity / 100}
        stroke={l.stroke}
        strokeWidth={t}
        strokeLinejoin="round"
      >
        {ellipse ? (
          <ellipse cx={w / 2} cy={h / 2} rx={(w - t) / 2} ry={(h - t) / 2} />
        ) : l.kind === 'Triangle' ? (
          <polygon points={`${w / 2},${t / 2} ${w - t / 2},${h - t / 2} ${t / 2},${h - t / 2}`} />
        ) : (
          <rect x={t / 2} y={t / 2} width={w - t} height={h - t} rx={l.radius} />
        )}
      </g>
    </svg>
  )
}
function TextContent({ l, canEdit }: { l: TextLayer; canEdit: boolean }) {
  const [editing, setEditing] = useState(false)
  const active = editing && canEdit
  const s = l.shadow
  return (
    <div
      onDoubleClick={() => {
        if (canEdit) setEditing(true)
      }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: l.vertical,
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        padding: l.padding,
        overflow: 'hidden',
        background: alpha(l.background, l.backgroundOpacity),
      }}
    >
      <div
        className="text-content"
        style={{
          position: 'relative',
          minHeight: active ? l.lineHeight * l.size : undefined,
          flexShrink: 0,
          fontFamily: fonts[l.family],
          fontSize: l.size,
          fontWeight: l.weight,
          fontStyle: l.italic ? 'italic' : 'normal',
          color: l.color,
          lineHeight: l.lineHeight,
          letterSpacing: l.tracking,
          whiteSpace: l.wrap ? 'pre-wrap' : 'pre',
          overflowWrap: 'anywhere',
          textAlign: l.align,
          transform:
            l.family === 'Bricolage Grotesque' && l.italic && l.align === 'center'
              ? 'translateX(-.075em)'
              : undefined,
          WebkitTextStroke: l.outlineWidth + 'px ' + l.outline,
          paintOrder: 'stroke fill',
          textShadow: s.opacity ? `${s.x}px ${s.y}px ${s.blur}px ${alpha(s.color, s.opacity)}` : 'none',
        }}
      >
        <span style={{ visibility: active ? 'hidden' : undefined }}>
          {l.content}
          {l.content.endsWith('\n') && <br />}
        </span>
        {active && (
          <textarea
            className="preview-text"
            aria-label="Edit preview text"
            autoFocus
            maxLength={10000}
            value={l.content}
            wrap={l.wrap ? 'soft' : 'off'}
            onFocus={(e) => e.target.select()}
            onChange={(e) => editText(l, e.target.value)}
            onBlur={() => {
              setEditing(false)
              endEdit()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur()
            }}
          />
        )}
      </div>
    </div>
  )
}
const Overlay = memo(function LayerView({
  l,
  interactive,
  groupId,
  editTextId,
}: {
  l: Layer
  interactive: boolean
  editTextId?: string
  groupId?: string
}) {
  if (!l.visible) return null
  const props = interactive
    ? {
        'data-layer': groupId ?? l.id,
        style: {
          pointerEvents: l.locked || l.type === 'objectives' ? 'none' : 'auto',
          cursor: l.locked ? 'default' : 'move',
        } as CSSProperties,
      }
    : { style: { pointerEvents: 'none' } as CSSProperties }
  const trim = l.trim
  if (l.type === 'group') {
    const box = visibleBox(l)
    const clipPath = trim
      ? `inset(${box.y}px ${WIDTH - box.x - box.w}px ${HEIGHT - box.y - box.h}px ${box.x}px)`
      : undefined
    return (
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', clipPath }}>
        <Reveal layer={l}>
          {l.children
            .slice()
            .reverse()
            .map((c) => (
              <Overlay key={c.id} l={c} groupId={l.id} interactive={interactive && !l.locked} />
            ))}
        </Reveal>
      </div>
    )
  }
  const s = l.shadow
  return (
    <div
      {...props}
      style={{
        ...props.style,
        clipPath: trim
          ? `inset(${trim.top * 100}% ${trim.right * 100}% ${trim.bottom * 100}% ${trim.left * 100}%)`
          : undefined,
        position: 'absolute',
        left: l.x,
        top: l.y,
        width: l.w,
        height: l.h,
        transform: 'rotate(' + l.rotation + 'deg)',
        opacity: l.opacity / 100,
        filter:
          l.type !== 'text' && s.opacity
            ? `drop-shadow(${s.x}px ${s.y}px ${s.blur}px ${alpha(s.color, s.opacity)})`
            : undefined,
      }}
    >
      <Reveal layer={l}>
        {l.type === 'shape' ? (
          <ShapeContent l={l} />
        ) : l.type === 'objectives' ? (
          <Objectives l={l} interactive={interactive && !l.locked} />
        ) : l.type === 'minimapHud' ? (
          <Minimap l={l} />
        ) : l.type === 'subCount' ? (
          <SubCount l={l} />
        ) : l.type === 'media' ? (
          <MediaView l={l} />
        ) : (
          <TextContent l={l} canEdit={interactive && !l.locked && editTextId === l.id} />
        )}
      </Reveal>
    </div>
  )
})

export const Renderer = memo(function Renderer({
  scene,
  scale,
  interactive = false,
  editTextId,
}: {
  scene: Scene
  scale: number
  editTextId?: string
  interactive?: boolean
}) {
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'clip', userSelect: 'none' }}>
      <div
        style={{
          width: WIDTH,
          height: HEIGHT,
          position: 'relative',
          transformOrigin: '0 0',
          transform: 'scale(' + scale + ')',
        }}
      >
        {scene.layers
          .slice()
          .reverse()
          .map((l) => (
            <Overlay key={l.id} l={l} editTextId={editTextId} interactive={interactive} />
          ))}
      </div>
    </div>
  )
})

const fit = () => Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT)
export function Preview() {
  const [project] = useState(() => read('preview'))
  const wid = sessionStorage.getItem('preview-workspace') || undefined
  return project ? (
    <Playback.Provider value={{ wid }}>
      <FullScene scene={current(project)} />
    </Playback.Provider>
  ) : null
}
export function FullScene({ scene }: { scene: Scene }) {
  const [scale, resize] = useState(fit)
  useLayoutEffect(() => {
    const update = () => resize(fit())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return (
    <div
      style={{ position: 'fixed', inset: 0, margin: 'auto', width: WIDTH * scale, height: HEIGHT * scale }}
    >
      <Renderer scene={scene} scale={scale} />
    </div>
  )
}
