import { WIDTH, HEIGHT, clamp, round, type Box, type Layer } from './model'

export function rotated(x: number, y: number, angle: number) {
  const a = (angle * Math.PI) / 180
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
}
function fullBox(layer: Layer): Box {
  return layer.type === 'group' ? union(layer.children.map(bounds)) : layer
}

// Trim fractions stay relative to the original source as the layer scales.
export function visibleBox(layer: Layer): Box {
  const box = fullBox(layer)
  const t = layer.trim
  if (!t) return box
  const w = box.w * (1 - t.left - t.right)
  const h = box.h * (1 - t.top - t.bottom)
  const shift = rotated(((t.left - t.right) * box.w) / 2, ((t.top - t.bottom) * box.h) / 2, layer.rotation)
  return { x: box.x + (box.w - w) / 2 + shift.x, y: box.y + (box.h - h) / 2 + shift.y, w, h }
}

export function cropLayer(layer: Layer, handle: string, dx: number, dy: number): Layer {
  const box = fullBox(layer)
  const move = rotated(dx, dy, -layer.rotation)
  const trim = { left: 0, right: 0, top: 0, bottom: 0, ...layer.trim }
  const maxX = 1 - Math.min(1, 1 / box.w)
  const maxY = 1 - Math.min(1, 1 / box.h)
  if (handle.includes('w')) trim.left = clamp(trim.left + move.x / box.w, 0, maxX - trim.right)
  if (handle.includes('e')) trim.right = clamp(trim.right - move.x / box.w, 0, maxX - trim.left)
  if (handle.includes('n')) trim.top = clamp(trim.top + move.y / box.h, 0, maxY - trim.bottom)
  if (handle.includes('s')) trim.bottom = clamp(trim.bottom - move.y / box.h, 0, maxY - trim.top)
  return { ...layer, trim: Object.values(trim).some(Boolean) ? trim : undefined }
}

export function bounds(source: Layer): Box {
  const layer = visibleBox(source)
  const a = rotated(layer.w, layer.h, source.rotation)
  const b = rotated(layer.w, -layer.h, source.rotation)
  const w = Math.max(Math.abs(a.x), Math.abs(b.x)),
    h = Math.max(Math.abs(a.y), Math.abs(b.y))
  return { x: layer.x + (layer.w - w) / 2, y: layer.y + (layer.h - h) / 2, w, h }
}
export function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}
export function translate<T extends Layer>(l: T, dx: number, dy: number): T {
  const moved = { ...l, x: round(l.x + dx), y: round(l.y + dy) }
  if (moved.type === 'group') moved.children = moved.children.map((c) => translate(c, dx, dy))
  return moved
}
// Inspector dimensions keep the chosen point fixed in world coordinates.
export function anchoredSize(l: Layer, w: number, h: number, scaleText: boolean): Layer {
  const ax = ((l.anchor % 3) - 1) / 2,
    ay = (Math.floor(l.anchor / 3) - 1) / 2
  const delta = rotated((l.w - w) * ax, (l.h - h) * ay, l.rotation)
  const next = {
    ...l,
    x: round(l.x + (l.w - w) / 2 + delta.x),
    y: round(l.y + (l.h - h) / 2 + delta.y),
    w: round(w),
    h: round(h),
  }
  if (next.type === 'text' && scaleText) next.size = clamp(round((next.size * h) / l.h), 1, 2000)
  return next
}
export function resized(l: Layer, handle: string, dx: number, dy: number, ratio: boolean): Layer {
  // Project into the layer's axes, then move its center so the opposite handle stays fixed.
  const move = rotated(dx, dy, -l.rotation)
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  const visible = visibleBox(l)
  let w = clamp(l.w + (sx * move.x * l.w) / visible.w, 1, 20000),
    h = clamp(l.h + (sy * move.y * l.h) / visible.h, 1, 20000)
  if (ratio) {
    // Project onto the original diagonal so the controlling axis never switches mid-drag.
    const vx = sx * visible.w
    const vy = sy * visible.h
    const factor = 1 + (vx * move.x + vy * move.y) / (vx * vx + vy * vy)
    const scale = clamp(factor, 1 / Math.min(l.w, l.h), 20000 / Math.max(l.w, l.h))
    w = l.w * scale
    h = l.h * scale
  }
  const anchorX = ((sx * visible.w) / l.w - (l.trim?.left ?? 0) + (l.trim?.right ?? 0)) / 2
  const anchorY = ((sy * visible.h) / l.h - (l.trim?.top ?? 0) + (l.trim?.bottom ?? 0)) / 2
  const shift = rotated(anchorX * (w - l.w), anchorY * (h - l.h), l.rotation)
  const x = round(l.x + (l.w - w) / 2 + shift.x),
    y = round(l.y + (l.h - h) / 2 + shift.y)
  const result = { ...l, x, y, w: round(w), h: round(h) }
  if (result.type === 'text' && sx && !ratio && w !== l.w) result.wrap = true
  if (result.type === 'text' && (ratio || (sx && sy)))
    result.size = clamp(round((result.size * h) / l.h), 1, 2000)
  return result
}
function nearest(points: number[], targets: number[], threshold: number) {
  let adjust = 0,
    guide: number | undefined
  for (const pt of points)
    for (const target of targets) {
      const diff = target - pt
      if (Math.abs(diff) < threshold) {
        threshold = Math.abs(diff)
        adjust = diff
        guide = target
      }
    }
  return { adjust, guide }
}
const axes = (n: number, d: number) => [n, n + d / 2, n + d]
export function snap(box: Box, others: Box[], threshold: number, grid: boolean) {
  const xs = axes(0, WIDTH),
    ys = axes(0, HEIGHT)
  for (const b of others) {
    xs.push(...axes(b.x, b.w))
    ys.push(...axes(b.y, b.h))
  }
  if (grid) {
    for (let i = 0; i <= WIDTH; i += 60) xs.push(i)
    for (let i = 0; i <= HEIGHT; i += 60) ys.push(i)
  }
  return {
    x: nearest(axes(box.x, box.w), xs, threshold),
    y: nearest(axes(box.y, box.h), ys, threshold),
  }
}

export function scaleSelection(layers: Layer[], items: Layer[], corner: string, dx: number, dy: number) {
  const box = union(items.map(bounds))
  const vx = corner.includes('w') ? -box.w : corner.includes('e') ? box.w : 0
  const vy = corner.includes('n') ? -box.h : corner.includes('s') ? box.h : 0
  const originX = box.x + (box.w - vx) / 2
  const originY = box.y + (box.h - vy) / 2
  const factor = 1 + (vx * dx + vy * dy) / (vx * vx + vy * vy)
  let min = 0
  let max = Infinity
  for (const item of items) {
    for (const child of item.type === 'group' ? item.children : [item]) {
      min = Math.max(min, 1 / child.w, 1 / child.h)
      max = Math.min(max, 20000 / child.w, 20000 / child.h)
    }
  }
  const scale = clamp(factor, min, max)
  function resize<T extends Exclude<Layer, { type: 'group' }>>(item: T): T {
    const next = {
      ...item,
      x: round(originX + (item.x - originX) * scale),
      y: round(originY + (item.y - originY) * scale),
      w: round(item.w * scale),
      h: round(item.h * scale),
    }
    if (next.type === 'text') next.size = clamp(round(next.size * scale), 1, 2000)
    return next
  }
  return layers.map((item) => {
    if (!items.includes(item)) return item
    return item.type === 'group' ? { ...item, children: item.children.map(resize) } : resize(item)
  })
}
