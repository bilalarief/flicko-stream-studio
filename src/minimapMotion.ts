import { clamp, type MinimapLayer } from './model'

const activeDrives = new Map<string, () => void>()
export function stopDriving(id: string) {
  activeDrives.get(id)?.()
}

type Position = Pick<MinimapLayer, 'lat' | 'lng' | 'heading' | 'speed'>
// Keep the local frame rate independent of project writes and network updates.
export const livePositions = new Map<string, Position>()

// A short stop in traffic should not immediately flatten the camera.
export function drivingDetector() {
  let driving = false
  let slowSince: number | undefined
  return (speed: number, now: number) => {
    const kmh = Math.abs(speed) * 3.6
    if (kmh >= 18) driving = true
    if (!driving || kmh >= 10) slowSince = undefined
    else {
      slowSince ??= now
      if (now - slowSince >= 1500) driving = false
    }
    return driving
  }
}

export function cameraTarget(l: MinimapLayer, inside = false, driving = false) {
  const threeD = l.mode === 'auto' ? inside || driving : l.mode === '3d'
  return { pitch: threeD ? 62 : 30, zoom: l.zoom - (threeD ? 0 : 0.8) }
}

export function advanceCamera(
  camera: ReturnType<typeof cameraTarget>,
  target: ReturnType<typeof cameraTarget>,
  dt: number,
) {
  const k = Math.min(1, Math.min(0.05, dt) * 5)
  camera.pitch += (target.pitch - camera.pitch) * k
  camera.zoom += (target.zoom - camera.zoom) * k
  if (Math.abs(target.pitch - camera.pitch) < 0.001 && Math.abs(target.zoom - camera.zoom) < 0.0001) {
    Object.assign(camera, target)
    return false
  }
  return true
}

const rad = Math.PI / 180
function move(lat: number, lng: number, east: number, north: number): [number, number] {
  return [
    ((lng + east / (111320 * Math.cos(lat * rad)) + 540) % 360) - 180,
    clamp(lat + north / 111320, -85, 85),
  ]
}
function waypoint(lat: number, lng: number) {
  const angle = Math.random() * 2 * Math.PI,
    d = 500 + Math.random() * 700
  return move(lat, lng, Math.sin(angle) * d, Math.cos(angle) * d)
}
export function drive(
  id: string,
  read: () => MinimapLayer | undefined,
  change: (values: Partial<MinimapLayer>, key?: string) => void,
) {
  const keys = new Set<string>()
  let frame = 0,
    last = 0,
    sent = 0
  let lat = 0,
    lng = 0,
    speed = 0,
    heading = 0
  function stop() {
    keys.clear()
    livePositions.delete(id)
    cancelAnimationFrame(frame)
    if (frame && read()) change({ lat, lng, heading, speed: 0 }, 'drive')
    frame = 0
  }
  function tick(t: number) {
    const l = read()
    if (!l) {
      stop()
      return
    }
    const dt = clamp((t - last) / 1000, 0, 0.05)
    last = t
    const up = keys.has('w') || keys.has('arrowup'),
      down = keys.has('s') || keys.has('arrowdown')
    const target = up ? 32 : down ? -10 : 0
    speed += (target - speed) * Math.min(1, dt * (target ? 1.4 : 2.2))
    const turn =
      Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
    heading =
      (heading + turn * 100 * dt * Math.min(1, Math.abs(speed) / 8) * (speed < 0 ? -1 : 1) + 360) % 360
    const d = speed * dt,
      r = heading * rad
    ;[lng, lat] = move(lat, lng, Math.sin(r) * d, Math.cos(r) * d)
    if (!target && Math.abs(speed) < 0.05) {
      stop()
      return
    }
    livePositions.set(id, { lat, lng, speed, heading })
    if (t - sent >= 100) {
      sent = t
      let destination = l.destination
      if (destination) {
        const [x, y] = destination
        const arrived = Math.hypot((x - lng) * Math.cos(lat * rad), y - lat) * 111320 < 30
        if (arrived) destination = waypoint(lat, lng)
      }
      change({ lat, lng, speed, heading, ...(destination !== l.destination ? { destination } : {}) }, 'drive')
    }
    frame = requestAnimationFrame(tick)
  }
  function down(e: KeyboardEvent) {
    const k = e.key.toLowerCase()
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.defaultPrevented ||
      (e.target as Element)?.closest?.('input:not([type=checkbox]),select,textarea,[contenteditable]') ||
      document.querySelector('dialog[open]')
    )
      return
    const l = read()
    if (
      !l?.visible ||
      !['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'v', 'q', 'e', 'b'].includes(k)
    )
      return
    e.preventDefault()
    if (k === 'b') {
      if (!e.repeat) change({ censored: !l.censored })
      return
    }
    if (k === 'v') {
      const current =
        l.mode === 'auto'
          ? document.querySelector<HTMLElement>('[data-minimap-id="' + CSS.escape(id) + '"]')?.dataset.mode
          : l.mode
      if (!e.repeat) change({ mode: current === '3d' ? '2d' : '3d' })
      return
    }
    if (k === 'q' || k === 'e') {
      change({ zoom: clamp(l.zoom + (k === 'q' ? -0.5 : 0.5), 15.5, 19) }, 'zoom')
      return
    }
    keys.add(k)
    if (!frame) {
      ;({ lat, lng, heading } = l)
      speed = 0
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  function up(e: KeyboardEvent) {
    keys.delete(e.key.toLowerCase())
  }
  activeDrives.set(id, stop)
  window.addEventListener('keydown', down, true)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', stop)
  return () => {
    activeDrives.delete(id)
    window.removeEventListener('keydown', down, true)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', stop)
    stop()
  }
}
