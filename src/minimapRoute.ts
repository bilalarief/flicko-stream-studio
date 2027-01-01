export type Point = [number, number]
const driver: Point = [180, 225]

const width = 360,
  height = 278
function inside(x: number, y: number) {
  return x >= 0 && x <= width && y >= 0 && y <= height
}

// Clip the segment at the first side of the map it crosses.
function edge([x, y]: Point, [u, v]: Point): Point {
  const dx = u - x,
    dy = v - y
  const tx = dx === 0 ? Infinity : ((dx > 0 ? width : 0) - x) / dx
  const ty = dy === 0 ? Infinity : ((dy > 0 ? height : 0) - y) / dy
  const t = Math.min(tx, ty)
  return [x + dx * t, y + dy * t]
}

export function northPoint(heading: number) {
  const angle = (heading * Math.PI) / 180
  return edge([180, 139], [180 - 500 * Math.sin(angle), 139 - 500 * Math.cos(angle)])
}

// Widen the projected route toward the driver, keeping a shared join at each turn.
export function routeRibbon(points: Point[], pitch: number) {
  const path = points.filter(
    ([x, y], i) => !i || Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) > 0.01,
  )
  if (path.length < 2) return ''
  const normals = path.slice(1).map(([x, y], i) => {
    const dx = x - path[i][0],
      dy = y - path[i][1],
      len = Math.hypot(dx, dy)
    return [-dy / len, dx / len]
  })
  const side = (sign: number) =>
    path.map(([x, y], i) => {
      const a = normals[Math.max(0, i - 1)],
        b = normals[Math.min(i, normals.length - 1)]
      const proximity = Math.max(0, 1 - Math.hypot(x - driver[0], y - driver[1]) / 260)
      const width = sign * (3.5 + proximity * (3 + (5 * (pitch - 30)) / 32))
      const k = width / Math.max(0.65, 1 + a[0] * b[0] + a[1] * b[1])
      return [x + (a[0] + b[0]) * k, y + (a[1] + b[1]) * k].join(',')
    })
  return [...side(1), ...side(-1).reverse()].join(' ')
}

export function visibleRoute(route: Point[]) {
  const points = [driver]
  let last = driver
  for (const p of route) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return
    if (!inside(...p)) {
      points.push(edge(last, p))
      break
    }
    points.push(p)
    last = p
  }
  // Both the route and the circle end at the same point, including when the goal is on screen.
  return { points, marker: points[points.length - 1] }
}

// Keep the same intersection while approaching it and driving through the turn.
export function demoRoute() {
  let lane = 0,
    turn = 0,
    exit = 0,
    goalX = NaN,
    goalY = NaN
  return (x: number, y: number, gx: number, gy: number): Point[] => {
    const offRoad = Math.min(Math.abs(x - lane), Math.abs(y - turn), Math.abs(x - exit)) > 12
    const missed = (y - turn) * Math.sign(gy - turn) > 12 && Math.abs(x - exit) > 12
    if (gx !== goalX || gy !== goalY || offRoad || missed) {
      goalX = gx
      goalY = gy
      lane = Math.round(x / 75) * 75
      exit = Math.round(gx / 75) * 75
      turn = Math.round((y + Math.sign(gy - y) * 60) / 60) * 60
      if (Math.abs(gy - y) < 60) turn = Math.round(y / 60) * 60
    }
    const route: Point[] = []
    if (Math.abs(x - exit) > 4) {
      if (Math.abs(y - turn) > 4) route.push([lane, y], [lane, turn])
      else route.push([x, turn])
      route.push([exit, turn])
    } else route.push([exit, y])
    route.push([exit, gy], [gx, gy])
    return route
  }
}
