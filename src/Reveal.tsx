import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Playback } from './MediaView'
import { visibleBox } from './geometry'
import { clamp, type Box, type Layer } from './model'

// Sailua's lightwave palette and diagonal threshold pattern. Clip the source
// behind the wave instead of painting opaque white over a transparent scene.
const lagoon = [
  [0, 26, 255],
  [13, 94, 249],
  [0, 156, 250],
  [0, 203, 223],
  [0, 221, 184],
  [88, 234, 175],
  [178, 246, 185],
]

function wave(source: HTMLDivElement, box: Box, duration: number) {
  const { x, y, w: width, h: height } = box
  if (!Number.isFinite(width + height) || !(width > 0 && height > 0)) return
  const canvas = document.createElement('canvas')
  const pixel = Math.max(3.2, width / 640, height / 360)
  const w = (canvas.width = Math.ceil(width / pixel))
  const h = (canvas.height = Math.ceil(height / pixel))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.className = 'dither-wave'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    position: 'absolute',
    pointerEvents: 'none',
    imageRendering: 'pixelated',
    left: x + 'px',
    top: y + 'px',
    width: width + 'px',
    height: height + 'px',
  })
  const image = ctx.createImageData(w, h)
  const distance = new Float32Array(w * h)
  const threshold = new Float32Array(w * h)
  const scale = Math.min(1, (h * 1.6) / w)
  const far = Math.hypot(0.4 * w * scale, h)
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const i = row * w + col
      const dx = Math.max(0, Math.abs(col - w / 2) - w * 0.1)
      distance[i] = Math.hypot(dx * scale, h - row) / far
      const a = (col + row) % 6,
        b = (col - row + 6 * h) % 6
      threshold[i] = Math.min(a, 6 - a, b, 6 - b) * 0.29 + ((col * 3 + row * 7) % 11) * 0.013
    }
  }
  source.after(canvas)
  let frame = 0
  const start = performance.now()
  function stop() {
    cancelAnimationFrame(frame)
    source.style.clipPath = ''
    canvas.remove()
  }
  function draw(now: number) {
    const t = (now - start) / duration
    if (t >= 1) return stop()
    const front = 1.52 * t - 0.21
    // Two quarter ellipses joined by the short horizontal origin bar.
    const rx = (front * far * width) / (scale * w),
      ry = (front * far * height) / h
    const bottom = y + height,
      left = x + 0.4 * width,
      right = x + 0.6 * width
    source.style.clipPath =
      front <= 0
        ? 'inset(100%)'
        : front >= 1
          ? ''
          : `path("M ${left - rx} ${bottom} A ${rx} ${ry} 0 0 1 ${left} ${bottom - ry} H ${right} A ${rx} ${ry} 0 0 1 ${right + rx} ${bottom} Z")`
    const data = image.data
    for (let i = 0; i < distance.length; i++) {
      const d = distance[i] - front
      const alpha = clamp((1 - Math.abs(d) * 3.25 - threshold[i]) / 0.2, 0, 1)
      data[i * 4 + 3] = 255 * alpha
      if (!alpha) continue
      const color = lagoon[clamp(Math.floor(3.5 + d * 16), 0, 6)]
      data[i * 4] = color[0]
      data[i * 4 + 1] = color[1]
      data[i * 4 + 2] = color[2]
    }
    ctx!.putImageData(image, 0, 0)
    frame = requestAnimationFrame(draw)
  }
  draw(start)
  return stop
}

export function Reveal({ layer, children }: { layer: Layer; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const { thumbnail } = useContext(Playback)
  const cue = thumbnail ? undefined : layer.entrance?.cue
  useLayoutEffect(() => {
    if (!ref.current || !layer.entrance || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (layer.entrance.preset === 'fade') {
      const el = ref.current
      el.dataset.reveal = 'fade'
      const anim = el.animate(
        [
          { opacity: 0, transform: 'translateY(56px)' },
          { opacity: 1, transform: 'translateY(0px)' },
        ],
        {
          duration: layer.entrance.duration,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'both',
        },
      )
      anim.onfinish = () => {
        delete el.dataset.reveal
      }
      return () => {
        anim.cancel()
        delete el.dataset.reveal
      }
    }
    const box = { ...visibleBox(layer) }
    if (layer.type !== 'group') {
      box.x = (layer.trim?.left ?? 0) * layer.w
      box.y = (layer.trim?.top ?? 0) * layer.h
    }
    return wave(ref.current, box, layer.entrance.duration)
    // Snapshot geometry at trigger time. Remote edits must not restart a reveal.
  }, [cue])
  if (!cue) return children
  return (
    <div ref={ref} style={{ position: 'absolute', inset: 0 }}>
      {children}
    </div>
  )
}
