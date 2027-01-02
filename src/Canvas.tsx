import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointer,
} from 'react'
import {
  Check,
  Copy,
  Expand,
  Grid3X3,
  Hand,
  ImagePlus,
  ImageOff,
  LayoutGrid,
  Magnet,
  Maximize,
  Minus,
  Monitor,
  MousePointer2,
  Plus,
  Redo2,
  Scan,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import { Renderer } from './Renderer'
import { Playback } from './MediaView'
import { clamp, current, HEIGHT, makeText, round, scenePosition, WIDTH, type Layer } from './model'
import {
  addScene,
  begin,
  editable,
  finish,
  get,
  history,
  insert,
  notify,
  select,
  set,
  switchScene,
  transient,
  transientScenePos,
  useEditor,
} from './store'
import { useRoom } from './remote'
import { bounds, cropLayer, visibleBox, resized, scaleSelection, snap, translate, union } from './geometry'
import { AddMenu, IconButton } from './ui'

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const corners = ['nw', 'ne', 'se', 'sw'] as const

function rotationCursor(angle: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${angle} 12 12)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path id="arc" d="M4 15 Q4 5 16 5 M12 2 L16 5 L12 9" stroke="white" stroke-width="4"/><use href="#arc" stroke="black" stroke-width="2"/></g></svg>`
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") 12 12, crosshair'
}

function resizeCursor(index: number, rotation: number) {
  const direction = index + Math.round(rotation / 45)
  return ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'][((direction % 4) + 4) % 4]
}

const origin = { x: 0, y: 0 }
type Point = typeof origin
type Drag = {
  marquee?: { original: string[]; base: string[] }
  sceneDrag?: { id: string; origin: Point; moved: boolean }
  start: Point
  pan?: Point
  items: Layer[]
  handle?: string
  cropping?: boolean
  layerTap?: boolean
  moved?: boolean
  angle: number
}
function Frame({ layer, scale, single }: { layer: Layer; scale: number; single: boolean }) {
  const box = visibleBox(layer)
  return (
    <div
      className={'selection' + (layer.locked ? ' locked' : '') + (layer.trim ? ' cropped' : '')}
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: box.w * scale,
        height: box.h * scale,
        transform: 'rotate(' + layer.rotation + 'deg)',
      }}
    >
      {single && !layer.locked && layer.type !== 'group' && (
        <>
          {handles.map(
            (handle, index) =>
              (handle.length === 2 || (index % 4 === 1 ? box.w : box.h) * scale >= 22) && (
                <div
                  key={handle}
                  data-handle={handle}
                  title="Drag to resize or Alt-drag to crop"
                  style={{
                    cursor: resizeCursor(index, layer.rotation),
                    zIndex: 1,
                    left: handle.includes('w') ? '0%' : handle.includes('e') ? '100%' : '50%',
                    top: handle.includes('n') ? '0%' : handle.includes('s') ? '100%' : '50%',
                  }}
                />
              ),
          )}
          {corners.map((corner, index) => {
            const west = corner.includes('w')
            const north = corner.includes('n')
            const inset = Math.min(
              (Math.min(layer.w, layer.h) * scale) / 3,
              12 + (layer.type === 'shape' ? layer.radius * scale * (1 - Math.SQRT1_2) : 0),
            )
            return (
              <Fragment key={corner}>
                <div
                  data-handle="corner-rotate"
                  title="Drag to rotate"
                  style={{
                    left: west ? -12 : 'calc(100% + 12px)',
                    top: north ? -12 : 'calc(100% + 12px)',
                    cursor: rotationCursor(layer.rotation + index * 90),
                  }}
                />
                {layer.type === 'shape' &&
                  layer.kind === 'Rectangle' &&
                  Math.min(layer.w, layer.h) * scale >= 40 && (
                    <div
                      data-handle={'radius-' + corner}
                      title="Drag to adjust corner radius"
                      style={{
                        left: west ? inset : 'calc(100% - ' + inset + 'px)',
                        top: north ? inset : 'calc(100% - ' + inset + 'px)',
                        cursor: resizeCursor(index * 2, layer.rotation),
                      }}
                    />
                  )}
              </Fragment>
            )
          })}
        </>
      )}
    </div>
  )
}
export function Canvas({
  onSelectOverlay,
  onTapEmpty,
}: { onSelectOverlay?: () => void; onTapEmpty?: () => void } = {}) {
  const { project, selection, tool, safe, grid, magnet, past, future } = useEditor()
  const roomState = useRoom((s) => s.state)
  const owner = !roomState || roomState.user.role === 'owner'
  const playback = useContext(Playback)
  const scene = current(project)
  const activeIndex = Math.max(
    0,
    project.scenes.findIndex((s) => s.id === scene.id),
  )
  const activePos = scenePosition(project.scenes, activeIndex)
  const stage = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const backgroundInput = useRef<HTMLInputElement>(null)
  const drag = useRef<Drag | null>(null)
  const touches = useRef<Map<number, Point>>(new Map())
  const pinch = useRef<{ startMid: Point; startDist: number; startPan: Point; startScale: number } | null>(
    null,
  )
  const skipCenter = useRef(false)
  const [size, resize] = useState({ w: 1, h: 1 })
  const [zoom, setZoom] = useState<number | null>(null)
  const [pan, setPan] = useState<Point | null>(null)
  const [guides, mark] = useState<Partial<Point>>({})
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null,
  )
  const [focusedScene, setFocusedScene] = useState<string | null>(null)
  const [space, hold] = useState(false)
  const [image, setImage] = useState('')
  const [fullscreen, expand] = useState(false)
  const hand = tool === 'hand' || space
  const desktop = size.w >= 960
  const fit = Math.max(
    0.05,
    Math.min(
      (size.w - (desktop ? 620 : size.w < 480 ? 36 : 72)) / WIDTH,
      (size.h - (desktop ? 250 : size.h < 360 ? 108 : 158)) / HEIGHT,
    ),
  )
  const scale = zoom ?? fit
  const centerBox = (box: { x: number; y: number; w: number; h: number }, nextScale: number): Point => ({
    x: (size.w - box.w * nextScale) / 2 - box.x * nextScale,
    y: (size.h - box.h * nextScale) / 2 - box.y * nextScale,
  })
  const activePan = pan ?? centerBox({ x: activePos.x, y: activePos.y, w: WIDTH, h: HEIGHT }, scale)
  const zoomBy = (step: number, anchor?: Point) => {
    const next = clamp(round(scale + step), 0.05, 3)
    const a = anchor ?? { x: size.w / 2, y: size.h / 2 }
    const wx = (a.x - activePan.x) / scale
    const wy = (a.y - activePan.y) / scale
    setZoom(next)
    setPan({ x: a.x - wx * next, y: a.y - wy * next })
  }
  useEffect(() => {
    const viewport = stage.current!
    function onWheel(event: WheelEvent) {
      if (fullscreen || drag.current || !event.deltaY) return
      // Prevent Ctrl+wheel and trackpad pinch from also zooming the page.
      event.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const anchor =
        event.clientX || event.clientY
          ? { x: event.clientX - rect.left, y: event.clientY - rect.top }
          : undefined
      zoomBy(event.deltaY > 0 ? -0.05 : 0.05, anchor)
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [fullscreen, scale, activePan.x, activePan.y, size.w, size.h])
  function reset() {
    setZoom(null)
    setPan(null)
  }
  function fitAll() {
    const positions = project.scenes.map((_, i) => scenePosition(project.scenes, i))
    const minX = Math.min(...positions.map((p) => p.x))
    const minY = Math.min(...positions.map((p) => p.y))
    const maxX = Math.max(...positions.map((p) => p.x + WIDTH))
    const maxY = Math.max(...positions.map((p) => p.y + HEIGHT))
    const box = { x: minX, y: minY, w: Math.max(WIDTH, maxX - minX), h: Math.max(HEIGHT, maxY - minY) }
    const padX = desktop ? 640 : size.w < 480 ? 36 : 96
    const padY = desktop ? 260 : size.h < 360 ? 108 : 176
    const next = clamp(round(Math.min((size.w - padX) / box.w, (size.h - padY) / box.h)), 0.05, 3)
    setZoom(next)
    setPan(centerBox(box, next))
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (skipCenter.current) {
      skipCenter.current = false
      return
    }
    reset()
  }, [scene.id])
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image)
    },
    [image],
  )
  useEffect(() => {
    const onFull = () => expand(document.fullscreenElement === stage.current)
    function press(e: KeyboardEvent) {
      if (e.code === 'Space' && !(e.target as Element)?.closest('input,textarea,select,button')) {
        hold(e.type === 'keydown')
        e.preventDefault()
      }
      if (e.key === 'Escape') {
        if (drag.current) end(true)
        setFocusedScene(null)
      }
    }
    const loseFocus = () => {
      hold(false)
      end(true)
    }
    window.addEventListener('keydown', press)
    window.addEventListener('keyup', press)
    window.addEventListener('blur', loseFocus)
    document.addEventListener('fullscreenchange', onFull)
    return () => {
      window.removeEventListener('keydown', press)
      window.removeEventListener('keyup', press)
      window.removeEventListener('blur', loseFocus)
      document.removeEventListener('fullscreenchange', onFull)
    }
  }, [])
  function start(e: ReactPointer<HTMLDivElement>) {
    if (e.pointerType === 'touch' && !fullscreen) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size === 2) {
        end(true)
        const [a, b] = [...touches.current.values()]
        const rect = stage.current!.getBoundingClientRect()
        pinch.current = {
          startMid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
          startDist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
          startPan: activePan,
          startScale: scale,
        }
        return
      }
      if (touches.current.size > 2) return
    }
    if (e.button > 1 || drag.current || fullscreen) return
    const target = e.target as HTMLElement
    if (target.closest('button,.zoom,.scene-actions,textarea')) return
    const start = { x: e.clientX, y: e.clientY }
    if (hand || e.button === 1) {
      drag.current = { start, pan: activePan, items: [], angle: 0 }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const sceneHeader = target.closest<HTMLElement>('[data-scene-drag]')
    if (sceneHeader) {
      const id = sceneHeader.dataset.sceneDrag!
      const idx = project.scenes.findIndex((s) => s.id === id)
      if (idx >= 0) {
        drag.current = {
          start,
          sceneDrag: { id, origin: scenePosition(project.scenes, idx), moved: false },
          items: [],
          angle: 0,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      return
    }
    const inactiveFrame = target.closest<HTMLElement>('[data-scene-frame]')
    if (inactiveFrame) {
      const sceneId = inactiveFrame.dataset.sceneFrame!
      const layerId = target.closest<HTMLElement>('[data-layer]')?.dataset.layer
      if (layerId) {
        skipCenter.current = true
        switchScene(sceneId)
        select([layerId])
        setFocusedScene(null)
        onSelectOverlay?.()
        return
      }
      setFocusedScene(sceneId)
      return
    }
    setFocusedScene(null)
    const insideActive = !!target.closest('.board')
    if (!insideActive) {
      // Dragging empty canvas background outside scene frames pans like Figma.
      drag.current = { start, pan: activePan, items: [], angle: 0 }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const handle = target.dataset.handle
    const id = target.closest<HTMLElement>('[data-layer]')?.dataset.layer
    if (!id && !handle) {
      const base = e.shiftKey ? selection : []
      drag.current = { start, marquee: { original: selection, base }, items: [], angle: 0 }
      select(base)
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (id) {
      if (e.shiftKey && selection.includes(id)) {
        select(selection.filter((key) => key !== id))
        return
      }
      if (!selection.includes(id)) select(e.shiftKey ? [...selection, id] : [id])
    }
    const items = editable().filter((l) => l.visible)
    if (!items.length) {
      if (id) onSelectOverlay?.()
      return
    }
    const rect = board.current!.getBoundingClientRect(),
      l = visibleBox(items[0])
    const angle = Math.atan2(
      e.clientY - rect.y - (l.y + l.h / 2) * scale,
      e.clientX - rect.x - (l.x + l.w / 2) * scale,
    )
    drag.current = { start, handle, items, angle, cropping: e.altKey, layerTap: !!id && !handle }
    begin()
    const capture = target.dataset.handle ? e.currentTarget : target
    capture.setPointerCapture(e.pointerId)
  }
  function move(e: ReactPointer) {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pinch.current && touches.current.size >= 2) {
        const [a, b] = [...touches.current.values()]
        const rect = stage.current!.getBoundingClientRect()
        const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }
        const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y))
        const { startMid, startDist, startPan, startScale } = pinch.current
        const nextScale = clamp(round(startScale * (dist / startDist)), 0.05, 3)
        const wx = (startMid.x - startPan.x) / startScale
        const wy = (startMid.y - startPan.y) / startScale
        setZoom(nextScale)
        setPan({ x: mid.x - wx * nextScale, y: mid.y - wy * nextScale })
        return
      }
    }
    const d = drag.current
    if (!d) return
    const mx = e.clientX - d.start.x,
      my = e.clientY - d.start.y
    if (Math.hypot(mx, my) > 5) d.moved = true
    if (d.sceneDrag) {
      if (!d.sceneDrag.moved && Math.hypot(mx, my) > 3) {
        d.sceneDrag.moved = true
        begin()
      }
      if (d.sceneDrag.moved) {
        transientScenePos(
          d.sceneDrag.id,
          round(d.sceneDrag.origin.x + mx / scale),
          round(d.sceneDrag.origin.y + my / scale),
        )
      }
      return
    }
    if (d.marquee) {
      const rect = board.current!.getBoundingClientRect()
      const left = Math.min(d.start.x, e.clientX) - rect.left
      const top = Math.min(d.start.y, e.clientY) - rect.top
      const width = Math.abs(mx),
        height = Math.abs(my)
      setMarquee({ left, top, width, height })
      const hits = scene.layers.filter((layer) => {
        const box = bounds(layer)
        return (
          layer.visible &&
          !layer.locked &&
          box.x * scale <= left + width &&
          (box.x + box.w) * scale >= left &&
          box.y * scale <= top + height &&
          (box.y + box.h) * scale >= top
        )
      })
      select([...new Set([...d.marquee.base, ...hits.map((l) => l.id)])])
      return
    }
    if (d.pan) {
      setPan({ x: d.pan.x + mx, y: d.pan.y + my })
      return
    }
    const gesture = get().gesture
    if (!gesture) return
    const layers = current(gesture.project).layers
    const dx = mx / scale,
      dy = my / scale,
      l = d.items[0]
    if (d.handle && d.cropping && (handles.includes(d.handle) || d.handle.startsWith('scale-'))) {
      const edge = d.handle.replace(/^scale-/, '')
      transient(layers.map((item) => (d.items.includes(item) ? cropLayer(item, edge, dx, dy) : item)))
    } else if (d.handle?.startsWith('radius-') && l.type === 'shape') {
      const radians = (l.rotation * Math.PI) / 180
      const limit = Math.min(l.w, l.h) / 2
      const localX = dx * Math.cos(radians) + dy * Math.sin(radians)
      const localY = dy * Math.cos(radians) - dx * Math.sin(radians)
      const corner = d.handle.slice('radius-'.length)
      const inward = (corner.includes('w') ? localX : -localX) + (corner.includes('n') ? localY : -localY)
      const radius = clamp(round(Math.min(l.radius, limit) + inward / (2 * (1 - Math.SQRT1_2))), 0, limit)
      transient(layers.map((a) => (a === l ? { ...l, radius } : a)))
    } else if (d.handle === 'corner-rotate') {
      const rect = board.current!.getBoundingClientRect()
      const box = visibleBox(l)
      const angle = Math.atan2(
        e.clientY - rect.y - (box.y + box.h / 2) * scale,
        e.clientX - rect.x - (box.x + box.w / 2) * scale,
      )
      const value = l.rotation + ((angle - d.angle) * 180) / Math.PI
      const rotation = (e.shiftKey ? Math.round(value / 15) * 15 : round(value)) % 360
      const next = { ...l, rotation }
      const after = visibleBox(next)
      transient(layers.map((a) => (a === l ? translate(next, box.x - after.x, box.y - after.y) : a)))
    } else if (d.handle) {
      if (d.handle.startsWith('scale-')) {
        transient(scaleSelection(layers, d.items, d.handle.slice(6), dx, dy))
        return
      }
      const proportional = l.ratio || e.shiftKey || (l.type === 'text' && d.handle.length === 2)
      const next = resized(l, d.handle, dx, dy, proportional)
      transient(layers.map((a) => (a === l ? next : a)))
    } else {
      const others = layers.filter((a) => a.visible && !d.items.includes(a))
      const box = union(d.items.map(bounds))
      const correction = snap(
        { ...box, x: box.x + dx, y: box.y + dy },
        others.map(bounds),
        magnet && !e.altKey ? 5 / scale : 0,
        grid,
      )
      mark({ x: correction.x.guide, y: correction.y.guide })
      transient(
        layers.map((a) =>
          d.items.includes(a) ? translate(a, dx + correction.x.adjust, dy + correction.y.adjust) : a,
        ),
      )
    }
  }
  function end(cancel = false, pointerId?: number) {
    if (pointerId !== undefined) {
      touches.current.delete(pointerId)
      if (touches.current.size < 2) pinch.current = null
    }
    const d = drag.current
    if (!d) return
    if (d.sceneDrag && !d.sceneDrag.moved && !cancel) {
      setFocusedScene((prev) => (prev === d.sceneDrag!.id ? null : d.sceneDrag!.id))
    }
    const tappedLayer = !cancel && d.layerTap && !d.moved
    const tappedEmpty = !cancel && !d.layerTap && !d.handle && !d.sceneDrag && !d.moved
    if (cancel && d.marquee) select(d.marquee.original)
    setMarquee(null)
    drag.current = null
    finish(cancel)
    mark({})
    if (tappedLayer) onSelectOverlay?.()
    else if (tappedEmpty) onTapEmpty?.()
  }
  const selected = scene.layers.filter((l) => l.visible && selection.includes(l.id))
  const scalable = selected.filter((l) => !l.locked)
  const shared = scalable.length > 1 || scalable[0]?.type === 'group' ? union(scalable.map(bounds)) : null
  const viewScale = fullscreen ? Math.min(size.w / WIDTH, size.h / HEIGHT) : scale
  const visibleScenes = fullscreen ? [scene] : project.scenes
  return (
    <main>
      <div className="tools">
        <IconButton
          label="Select (V)"
          aria-pressed={tool === 'pointer'}
          onClick={() => set({ tool: 'pointer' })}
        >
          <MousePointer2 />
        </IconButton>
        <IconButton label="Pan (H)" aria-pressed={tool === 'hand'} onClick={() => set({ tool: 'hand' })}>
          <Hand />
        </IconButton>
        <i />
        <AddMenu small />
        <IconButton label="Add text (T)" onClick={() => insert([makeText()])}>
          <Type />
        </IconButton>
        <span className="spacer" />
        <input
          hidden
          ref={backgroundInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) {
              if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 16000000)
                notify('Choose a supported image under 16 MB')
              else setImage(URL.createObjectURL(file))
            }
            e.target.value = ''
          }}
        />
        <IconButton
          label={image ? 'Remove test background' : 'Test background • editor only'}
          onClick={() => (image ? setImage('') : backgroundInput.current?.click())}
        >
          {image ? <ImageOff /> : <ImagePlus />}
        </IconButton>
        <IconButton
          label="Snap to guides (Alt to suspend)"
          aria-pressed={magnet}
          onClick={() => set({ magnet: !magnet })}
        >
          <Magnet />
        </IconButton>
        <IconButton label="Grid" aria-pressed={grid} onClick={() => set({ grid: !grid })}>
          <Grid3X3 />
        </IconButton>
        <IconButton label="Safe areas" aria-pressed={safe} onClick={() => set({ safe: !safe })}>
          <Scan />
        </IconButton>
        <i />
        <IconButton
          label="Fullscreen preview"
          onClick={() => stage.current?.requestFullscreen().catch(() => notify('Fullscreen unavailable'))}
        >
          <Maximize />
        </IconButton>
        <i />
        <IconButton label="Undo (Ctrl Z)" disabled={!past.length} onClick={() => history()}>
          <Undo2 />
        </IconButton>
        <IconButton label="Redo (Ctrl Shift Z)" disabled={!future.length} onClick={() => history(true)}>
          <Redo2 />
        </IconButton>
      </div>
      <div
        ref={stage}
        className={'stage' + (hand ? ' hand' : '')}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={(e) => end(false, e.pointerId)}
        onPointerCancel={(e) => end(true, e.pointerId)}
        onLostPointerCapture={(e) => end(false, e.pointerId)}
      >
        {visibleScenes.map((s) => {
          const isActive = s.id === scene.id
          const idx = project.scenes.findIndex((item) => item.id === s.id)
          const pos = scenePosition(project.scenes, idx)
          const isPublished = !roomState?.hidden && roomState?.published?.id === s.id
          const transform = fullscreen
            ? 'none'
            : `translate(${pos.x * viewScale + activePan.x}px,${pos.y * viewScale + activePan.y}px)`
          const isFocused = !fullscreen && focusedScene === s.id
          const sceneActions = isFocused ? (
            <div className="scene-actions" role="toolbar" aria-label={s.name + ' actions'}>
              {!isActive ? (
                <button
                  className="primary"
                  onClick={() => {
                    skipCenter.current = true
                    switchScene(s.id)
                    setFocusedScene(null)
                  }}
                >
                  <Check size={14} />
                  Make active
                </button>
              ) : (
                <span className="active-pill">Active</span>
              )}
              {owner && (
                <button
                  className="outline"
                  title="Duplicate scene"
                  onClick={() => {
                    addScene(s)
                    setFocusedScene(null)
                  }}
                >
                  <Copy size={14} />
                  Duplicate
                </button>
              )}
              {owner && project.scenes.length > 1 && (
                <button
                  className="outline danger"
                  title="Delete scene"
                  onClick={() => {
                    set({ dialog: 'deleteScene', deleteId: s.id })
                    setFocusedScene(null)
                  }}
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              )}
            </div>
          ) : null
          if (!isActive) {
            return (
              <div
                key={s.id}
                className={'scene-frame' + (isFocused ? ' focused' : '')}
                data-scene={s.id}
                data-scene-frame={s.id}
                data-active="false"
                onDoubleClick={() => {
                  skipCenter.current = true
                  switchScene(s.id)
                  setFocusedScene(null)
                }}
                style={{
                  width: WIDTH * viewScale,
                  height: HEIGHT * viewScale,
                  transform,
                }}
              >
                {sceneActions}
                <div
                  className="frame-caption"
                  data-scene-drag={s.id}
                  title="Drag to move scene frame, click for actions"
                >
                  <Monitor size={15} />
                  <strong>{s.name}</strong>
                  {isPublished && <small>Published</small>}
                  <span className="spacer" />
                  1920 × 1080
                </div>
                <Playback.Provider value={{ ...playback, silent: true, thumbnail: true }}>
                  <Renderer scene={s} scale={viewScale} interactive={!fullscreen} />
                </Playback.Provider>
              </div>
            )
          }
          return (
            <div
              key={s.id}
              className="board"
              data-scene={s.id}
              data-active="true"
              ref={board}
              style={{
                width: WIDTH * viewScale,
                height: HEIGHT * viewScale,
                transform,
              }}
            >
              {sceneActions}
              {!fullscreen && (
                <div className="caption" data-scene-drag={s.id} title="Drag to move scene frame, click for actions">
                  <Monitor size={15} />
                  <strong>{s.name}</strong>
                  {isPublished && <small>Published</small>}
                  <span className="spacer" />
                  1920 × 1080
                </div>
              )}
              {image && !fullscreen && (
                <img
                  className="backdrop"
                  src={image}
                  alt=""
                  draggable={false}
                  onError={() => {
                    setImage('')
                    notify('Cannot load image')
                  }}
                />
              )}
              <Renderer
                scene={s}
                scale={viewScale}
                interactive={!fullscreen}
                editTextId={!hand && selection.length === 1 ? selection[0] : undefined}
              />
              {!fullscreen && (
                <>
                  {marquee && <div className="marquee" style={marquee} />}
                  {grid && (
                    <div
                      className="grid"
                      style={{ backgroundSize: 60 * scale + 'px ' + 60 * scale + 'px' }}
                    />
                  )}
                  {safe && (
                    <>
                      <div className="safe" style={{ inset: '5%' }} />
                      <div className="safe" style={{ inset: '10%' }} />
                    </>
                  )}
                  {guides.x != null && <div className="guide vertical" style={{ left: guides.x * scale }} />}
                  {guides.y != null && <div className="guide horizontal" style={{ top: guides.y * scale }} />}
                  {selected.map((l) => (
                    <Frame key={l.id} layer={l} scale={scale} single={scalable.length === 1} />
                  ))}
                  {shared && (
                    <div
                      className="shared-frame"
                      style={{
                        left: shared.x * scale,
                        top: shared.y * scale,
                        width: shared.w * scale,
                        height: shared.h * scale,
                      }}
                    >
                      {handles.map((corner, index) => (
                        <div
                          key={corner}
                          data-handle={'scale-' + corner}
                          title="Drag to scale or Alt-drag to crop"
                          style={{
                            left: corner.includes('w') ? 0 : corner.includes('e') ? '100%' : '50%',
                            top: corner.includes('n') ? 0 : corner.includes('s') ? '100%' : '50%',
                            cursor: resizeCursor(index, 0),
                          }}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}
        {!fullscreen && (
          <div className="zoom">
            <IconButton label="Zoom out" disabled={scale <= 0.05} onClick={() => zoomBy(-0.1)}>
              <Minus />
            </IconButton>
            <button
              title="Actual size"
              onClick={() => {
                setZoom(1)
                setPan(centerBox({ x: activePos.x, y: activePos.y, w: WIDTH, h: HEIGHT }, 1))
              }}
            >
              {Math.round(scale * 100)}%
            </button>
            <IconButton label="Zoom in" disabled={scale >= 3} onClick={() => zoomBy(0.1)}>
              <Plus />
            </IconButton>
            <i />
            <button title="Fit to canvas" onClick={reset}>
              <Expand size={15} />
              Fit
            </button>
            {project.scenes.length > 1 && (
              <button title="Fit all scenes" onClick={fitAll}>
                <LayoutGrid size={15} />
                All
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
