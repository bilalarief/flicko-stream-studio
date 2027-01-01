import { northPoint, routeRibbon, visibleRoute, demoRoute, type Point } from './minimapRoute'
import { useContext, useId, useLayoutEffect, useRef, useState, useEffect } from 'react'
import { EyeOff } from 'lucide-react'
import { drivingDetector, advanceCamera, cameraTarget, livePositions, drive } from './minimapMotion'
import { makeMinimap, type MinimapLayer } from './model'
import { Playback } from './MediaView'
import './minimap.css'

const night = {
  ground: '#262c66',
  road: '#323987',
  main: '#383b88',
  park: '#212759',
  footprint: '#1f2557',
  shadow: '#171c48',
  wall: '#20265a',
  roof: '#303774',
}
const day = {
  ground: '#dce5f0',
  road: '#f8fbff',
  main: '#ffffff',
  park: '#b6e2cf',
  footprint: '#bfcee1',
  shadow: '#92a8c6',
  wall: '#adbfda',
  roof: '#edf3fb',
}
function mapPalette(lighting: MinimapLayer['lighting']) {
  if (lighting === 'day') return day
  if (lighting === 'night') return night
  const hour = new Date().getHours()
  return hour >= 6 && hour < 18 ? day : night
}

const rad = Math.PI / 180
const east = 111320 * Math.cos(-6.9025 * rad)
function paintRoute(marker: HTMLDivElement, line: SVGPolygonElement, route: Point[] | null, pitch: number) {
  if (!route || !route.length) {
    marker.style.display = 'none'
    line.setAttribute('points', '')
    return
  }
  const clipped = visibleRoute(route)
  if (!clipped) {
    marker.style.display = 'none'
    line.setAttribute('points', '')
    return
  }
  marker.style.display = ''
  const [x, y] = clipped.marker
  marker.style.transform = 'translate(' + x + 'px,' + y + 'px)'
  line.setAttribute('points', routeRibbon(clipped.points, pitch))
}

// Project the same street grid in both views, with the camera following the driver.
function draw(
  ctx: CanvasRenderingContext2D,
  l: MinimapLayer,
  camera: ReturnType<typeof cameraTarget>,
  roads: ReturnType<typeof demoRoute>,
  palette: typeof night,
) {
  const x = (l.lng - 107.6186) * east,
    y = (l.lat + 6.9025) * 111320
  const angle = l.heading * rad,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const opacity = Math.min(1, Math.max(0, (camera.pitch - 30) / 32)) * 0.96
  const tilt = camera.pitch * rad
  const sin = Math.sin(tilt),
    cos = Math.cos(tilt)
  const scale = (512 * 2 ** camera.zoom) / (360 * east)
  const depth = (a: number, b: number) => (a - x) * s + (b - y) * c
  function project(a: number, b: number, z = 0): Point {
    const d = depth(a, b) * scale
    const perspective = 1 / Math.max(0.25, 1 + (d * sin - z * scale * cos) / 620)
    return [
      180 + ((a - x) * c - (b - y) * s) * scale * perspective,
      225 - (d * cos + z * scale * sin) * perspective,
    ]
  }
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.fillStyle = palette.ground
  ctx.fillRect(0, 0, 360, 278)
  function polygon(color: string, ...points: Point[]) {
    ctx.beginPath()
    for (const point of points) ctx.lineTo(...point)
    ctx.fillStyle = color
    ctx.fill()
  }
  const blocks: { a: number; b: number; w: number; h: number; z: number }[] = []
  const radius = Math.ceil((400 + 1100 * opacity) / scale / 60) + 2
  const col = Math.floor(x / 75),
    row = Math.floor(y / 60)
  for (let i = col - radius; i <= col + radius; i++)
    for (let j = row - radius; j <= row + radius; j++) {
      const a = i * 75,
        b = j * 60
      const [u, v] = project(a + 37, b + 30)
      if (u < -140 * scale || u > 360 + 140 * scale || v < -100 * scale || v > 278 + 140 * scale) continue
      const strip = (x1: number, y1: number, x2: number, y2: number, color: string) =>
        polygon(color, project(x1, y1), project(x2, y1), project(x2, y2), project(x1, y2))
      strip(a - 4, b - 4, a + 79, b + 4, palette.road)
      strip(a - 4, b - 4, a + 4, b + 64, palette.road)
      if (j % 4 === 1) strip(a - 4, b - 3, a + 79, b + 3, palette.main)
      if (i % 4 === 0) strip(a - 3, b - 4, a + 3, b + 64, palette.main)
      if (Math.abs(i * 7 + j * 3 + 4) % 11 === 0) {
        strip(a + 6, b + 6, a + 69, b + 54, palette.park)
        continue
      }
      // Stable lots and roof heights keep the city fixed as the camera turns.
      for (let k = 0; k < 6; k++) {
        const seed = Math.abs(Math.sin(i * 13 + j * 71 + k * 29) * 9967) | 0
        if (seed % 7 === 0) continue
        blocks.push({
          a: a + 8 + (k % 3) * 20,
          b: b + 8 + Math.floor(k / 3) * 23,
          w: 12 + (seed % 6),
          h: 13 + (seed % 8),
          z: 4 + (seed % 15),
        })
      }
    }
  blocks.sort((p, q) => depth(q.a, q.b) - depth(p.a, p.b))
  for (const { a, b, w, h, z } of blocks) {
    const corners: Point[] = [
      [a, b],
      [a + w, b],
      [a + w, b + h],
      [a, b + h],
    ]
    if (opacity < 0.98) polygon(palette.footprint, ...corners.map(([i, j]) => project(i, j)))
    if (opacity < 0.02) continue
    ctx.globalAlpha = opacity
    const roof = corners.map(([i, j]) => project(i, j, z))
    {
      for (const k of [c > 0 ? 0 : 2, s > 0 ? 3 : 1]) {
        const next = (k + 1) % 4
        polygon(
          k % 2 ? palette.shadow : palette.wall,
          project(...corners[k]),
          project(...corners[next]),
          roof[next],
          roof[k],
        )
      }
    }
    polygon(palette.roof, ...roof)
    ctx.globalAlpha = 1
  }
  const dest = l.destination
  const route = dest
    ? roads(
        x,
        y,
        (dest[0] - 107.6186) * east,
        (dest[1] + 6.9025) * 111320,
      ).map(([a, b]) => project(a, b))
    : null
  return { route, hit: blocks.some(({ a, b, w, h }) => x >= a && x <= a + w && y >= b && y <= b + h) }
}

export function Minimap({ l }: { l: MinimapLayer }) {
  const playback = useContext(Playback)
  const thumbnail = !!playback?.thumbnail
  const onlineEnabled = !!l.online && !thumbnail
  const gradientId = useId()
  const line = useRef<SVGPolygonElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const inside = useRef(false)
  const hud = useRef<HTMLDivElement>(null)
  const streets = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const needsFrame = useRef(false)
  useLayoutEffect(() => {
    setReady(false)
    inside.current = false
    needsFrame.current = true
    if (!onlineEnabled) return
    function onReady(e: MessageEvent) {
      if (e.source !== streets.current?.contentWindow) return
      if (e.data === 'minimap-ready') {
        setReady(true)
        needsFrame.current = true
      }
      if (e.data && 'waypoint' in e.data && marker.current && line.current)
        paintRoute(
          marker.current,
          line.current,
          Array.isArray(e.data.waypoint) ? e.data.waypoint : null,
          e.data.pitch,
        )
      if (typeof e.data?.minimapInside === 'boolean') {
        inside.current = e.data.minimapInside
        needsFrame.current = true
      }
    }
    window.addEventListener('message', onReady)
    return () => window.removeEventListener('message', onReady)
  }, [onlineEnabled])
  useLayoutEffect(() => {
    needsFrame.current = true
  }, [ready])
  const offlineInside = useRef(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const north = useRef<HTMLDivElement>(null)
  const speed = useRef<HTMLSpanElement>(null)
  const latest = useRef(l)
  useLayoutEffect(() => {
    latest.current = l
  }, [l])
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const roads = demoRoute()
    let palette = mapPalette(latest.current.lighting)
    let checkTime = 0
    const detectDriving = drivingDetector()
    let driving = false
    let indoorHeld = false
    let indoorLeftAt = -1
    let previous = latest.current
    const camera = cameraTarget(previous)
    let last = performance.now(),
      frame = 0
    let moving = false
    const position = {
      lat: previous.lat,
      lng: previous.lng,
      heading: previous.heading,
      speed: previous.speed,
    }
    function render(t: number) {
      const layer = latest.current
      const live = livePositions.get(layer.id)
      const dt = Math.max(0, (t - last) / 1000)
      last = t
      if (!thumbnail) frame = requestAnimationFrame(render)
      if (t >= checkTime || layer.lighting !== previous.lighting) {
        checkTime = t + 1000
        const current = mapPalette(layer.lighting)
        if (current !== palette) needsFrame.current = true
        palette = current
        hud.current!.dataset.theme = palette === day ? 'day' : 'night'
      }
      const inCar = detectDriving(live?.speed ?? layer.speed, t)
      if (inCar !== driving) needsFrame.current = true
      driving = inCar
      if (!needsFrame.current && !moving && !live && previous === layer && t !== 0) return
      needsFrame.current = false
      const online = streets.current?.classList.contains('loaded')
      const rawInside = online ? inside.current : offlineInside.current
      if (rawInside) {
        indoorHeld = true
        indoorLeftAt = -1
      } else if (indoorHeld) {
        if (indoorLeftAt < 0) indoorLeftAt = t
        if (t - indoorLeftAt >= 3000) {
          indoorHeld = false
          indoorLeftAt = -1
        }
      }
      const target = cameraTarget(layer, indoorHeld, driving)
      hud.current!.dataset.mode = target.pitch === 62 ? '3d' : '2d'
      moving = advanceCamera(camera, target, dt)
      // Remote scenes receive fewer samples. Interpolate across the shortest bearing arc.
      const blend = live || (!layer.speed && !position.speed) ? 1 : Math.min(1, dt * 16)
      const dest = live ?? layer
      position.heading += (((dest.heading - position.heading + 540) % 360) - 180) * blend
      position.lat += (dest.lat - position.lat) * blend
      position.lng += (dest.lng - position.lng) * blend
      position.speed += (dest.speed - position.speed) * blend
      if (
        !live &&
        Math.abs(position.speed - dest.speed) < 0.01 &&
        Math.abs(position.lat - dest.lat) + Math.abs(position.lng - dest.lng) < 1e-8
      ) {
        Object.assign(position, { lat: dest.lat, lng: dest.lng, heading: dest.heading, speed: dest.speed })
      } else moving = true
      previous = layer
      const { lat, lng, heading } = position
      const [nx, ny] = northPoint(heading)
      north.current!.style.left = nx + 'px'
      north.current!.style.top = ny + 'px'
      speed.current!.textContent = String(Math.round(Math.abs(position.speed) * 3.6))
      const map = streets.current
      if (map)
        map.contentWindow?.postMessage(
          {
            camera: {
              lat,
              lng,
              heading,
              ...camera,
              palette,
              destination: layer.destination,
              auto: layer.mode === 'auto',
            },
          },
          '*',
        )
      if (!layer.destination && marker.current && line.current) {
        paintRoute(marker.current, line.current, null, camera.pitch)
      }
      if (!online) {
        const { hit, route } = draw(ctx!, { ...layer, ...position }, camera, roads, palette)
        paintRoute(marker.current!, line.current!, route, camera.pitch)
        if (hit !== offlineInside.current) {
          offlineInside.current = hit
          needsFrame.current = true
        }
      }
    }
    render(0)
    last = performance.now()
    return () => cancelAnimationFrame(frame)
  }, [l.id, thumbnail])
  return (
    <div
      className="minimap-hud"
      data-minimap-id={l.id}
      data-censored={l.censored ? 'true' : 'false'}
      ref={hud}
      style={{ transform: 'scale(' + Math.min(l.w / 384, l.h / 324) + ')' }}
    >
      <div className="mini">
        <div className="view">
          <canvas
            ref={canvas}
            aria-label="Minimap HUD"
            width={720}
            height={556}
            style={ready ? { display: 'none' } : undefined}
          />
          {onlineEnabled && (
            <iframe
              title="Original minimap"
              sandbox="allow-scripts allow-same-origin"
              ref={streets}
              tabIndex={-1}
              className={ready ? 'loaded' : ''}
              src="/minimap-map.html"
              onLoad={() => {
                needsFrame.current = true
              }}
            />
          )}
        </div>
        <div className="speed-frost" aria-hidden="true" />
        <svg
          className="minimap-route"
          aria-hidden="true"
          viewBox="0 0 360 278"
          preserveAspectRatio="none"
          fill="none"
        >
          <defs>
            <radialGradient id={gradientId} gradientUnits="userSpaceOnUse" cx="180" cy="225" r="245">
              <stop stopColor="#54caff" />
              <stop offset="38%" stopColor="#00a6ff" />
              <stop offset="75%" stopColor="#008fff" stopOpacity=".84" />
              <stop offset="100%" stopColor="#008bff" stopOpacity=".32" />
            </radialGradient>
          </defs>
          <polygon ref={line} fill={'url(#' + gradientId + ')'} />
        </svg>
        <div className="spd">
          <span ref={speed} /> <span className="speed-unit">km/h</span>
        </div>
        <div className="waypoint" ref={marker} aria-label="Destination" />
        <div ref={north} className="nb">
          N
        </div>
        <svg className="me" viewBox="0 0 48 36" aria-label="Current position">
          <path d="M18.6 4Q24 -2.4 29.4 4L45 24Q51 34 39 35H9Q-3 34 3 24Z" fill="#fff" />
        </svg>
        {l.censored && (
          <div className="censor-badge" role="status">
            <EyeOff size={15} aria-hidden="true" />
            <span>Location hidden</span>
          </div>
        )}
      </div>
    </div>
  )
}

export function MinimapDemo() {
  const [layer, setLayer] = useState(makeMinimap)
  const latest = useRef(layer)
  useLayoutEffect(() => {
    latest.current = layer
  }, [layer])
  useEffect(
    () =>
      drive(
        layer.id,
        () => latest.current,
        (values) => setLayer((prev) => ({ ...prev, ...values })),
      ),
    [layer.id],
  )
  return <Minimap l={layer} />
}
