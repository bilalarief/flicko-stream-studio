import { z } from 'zod'
import { mediaFields } from './mediaSchema'

export const WIDTH = 1920,
  HEIGHT = 1080
export const fonts = {
  'Bricolage Grotesque': '"Bricolage Grotesque Variable", sans-serif',
  'Plus Jakarta Sans': '"Plus Jakarta Sans Variable", sans-serif',
  Arial: 'Arial, sans-serif',
  Impact: 'Impact, "Arial Black", sans-serif',
  Georgia: 'Georgia, serif',
  'Courier New': '"Courier New", monospace',
}
export const shapes = ['Rectangle', 'Circle', 'Ellipse', 'Line', 'Triangle'] as const
export type Shape = (typeof shapes)[number]
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/)
const percent = z.number().min(0).max(100)
const coord = z.number().min(-100000).max(100000)
const dimension = z.number().min(1).max(20000)
const label = z.string().min(1).max(120)
const id = z.string().regex(/^[\w-]{1,80}$/)
const shadow = z.object({
  color,
  opacity: percent,
  blur: z.number().min(0).max(200),
  x: coord,
  y: coord,
})
const fraction = z.number().min(0).max(1)
const trim = z
  .object({ left: fraction, right: fraction, top: fraction, bottom: fraction })
  .refine((t) => t.left + t.right < 1 && t.top + t.bottom < 1)
const base = z.object({
  entrance: z
    .object({ preset: z.enum(['dither', 'fade']), duration: z.number().min(200).max(4000), cue: id })
    .optional(),
  trim: trim.optional(),
  id,
  name: label,
  visible: z.boolean(),
  locked: z.boolean(),
  ratio: z.boolean(),
  x: coord,
  y: coord,
  w: dimension,
  h: dimension,
  rotation: coord,
  opacity: percent,
  shadow,
  anchor: z.number().int().min(0).max(8).default(0),
})
const shape = base.extend({
  type: z.literal('shape'),
  kind: z
    .union([z.enum(shapes), z.literal('Rounded rectangle')])
    .transform((kind) => (kind === 'Rounded rectangle' ? ('Rectangle' as const) : kind)),
  fill: color,
  fillOpacity: percent,
  stroke: color,
  thickness: z.number().min(0).max(500),
  radius: z.number().min(0).max(10000),
})
const text = base.extend({
  type: z.literal('text'),
  content: z.string().max(10000),
  family: z.enum(Object.keys(fonts) as (keyof typeof fonts)[]),
  size: z.number().min(1).max(2000),
  weight: z.number().min(100).max(900),
  italic: z.boolean(),
  align: z.enum(['left', 'center', 'right']),
  vertical: z.enum(['start', 'center', 'end']),
  lineHeight: z.number().min(0.1).max(10),
  tracking: z.number().min(-500).max(500),
  color,
  wrap: z.boolean(),
  outline: color,
  outlineWidth: z.number().min(0).max(100),
  background: color,
  backgroundOpacity: percent,
  padding: z.number().min(0).max(500),
})
const media = base.extend(mediaFields)
const pinpoint = z.object({
  id,
  name: z.string().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})
export type MinimapPinpoint = z.infer<typeof pinpoint>
const minimapHud = base.extend({
  type: z.literal('minimapHud'),
  lighting: z.enum(['auto', 'day', 'night']).optional(),
  online: z.boolean().optional(),
  censored: z.boolean().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  destination: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).nullable().optional(),
  pinpoints: z.array(pinpoint).max(30).optional(),
  activePinpoint: id.optional(),
  heading: z.number().min(0).max(360),
  speed: z.number().min(-10).max(32),
  zoom: z.number().min(15.5).max(19),
  mode: z.enum(['auto', '2d', '3d']),
})
export type MinimapLayer = z.infer<typeof minimapHud>
export function makeMinimap(): MinimapLayer {
  const lat = -6.9025,
    lng = 107.6186
  return {
    ...basic('Minimap HUD'),
    type: 'minimapHud',
    x: 18,
    y: 746,
    w: 384,
    h: 324,
    ratio: true,
    lat,
    lng,
    heading: 0,
    speed: 0,
    zoom: 18.4,
    mode: 'auto',
    online: true,
    destination: null,
    pinpoints: [],
  }
}
export const objectivePresets = ['Pasar', 'Pita', 'Tenun'] as const
export const maxObjectives = 12
export const objectiveTextLimit = 48
const objectiveItem = z.object({ id, text: z.string().max(objectiveTextLimit), done: z.boolean() })
const objectives = base.extend({
  type: z.literal('objectives'),
  preset: z.enum(objectivePresets),
  items: z
    .array(objectiveItem)
    .min(1)
    .max(maxObjectives)
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length),
  activeItem: id.optional(),
  focusDelay: z.number().min(1).max(30),
  listCue: id.optional(),
})
export type ObjectiveLayer = z.infer<typeof objectives>
export function activeObjective(l: ObjectiveLayer) {
  return l.items.find((i) => i.id === l.activeItem && !i.done) ?? l.items.find((i) => !i.done)
}
export const objectiveSizes = {
  Pasar: { width: 444, height: 384, step: 54, first: 126, compact: [372, 82] },
  Pita: { width: 440, height: 396, step: 63, first: 119, compact: [392, 100] },
  Tenun: { width: 468, height: 372, step: 50, first: 123, compact: [400, 82] },
} as const
export function objectiveSize(preset: ObjectiveLayer['preset'], count: number) {
  const { width, height, step } = objectiveSizes[preset]
  return { w: width, h: height + step * (count - 4) }
}
export function makeObjectives(): ObjectiveLayer {
  const preset = 'Pita'
  return {
    ...basic('Objectives'),
    type: 'objectives',
    preset,
    ratio: true,
    x: 54,
    y: 54,
    ...objectiveSize(preset, 4),
    focusDelay: 4,
    items: ['Visit Braga', 'Try batagor', 'Ride an angkot', 'Find a street mural'].map((text, i) => ({
      id: uid(),
      text,
      done: i === 0,
    })),
  }
}
export const subCountTones = ['bold', 'calm'] as const
export const subCountSizes = ['standard', 'compact'] as const
const subCount = base.extend({
  type: z.literal('subCount'),
  preset: z.enum(objectivePresets),
  tone: z.enum(subCountTones),
  size: z.enum(subCountSizes),
  mode: z.enum(['dummy', 'live']),
  channel: z.string().max(200),
  avatar: z.string().max(2048).optional(),
  count: z.number().int().min(0).max(9999999999),
  gain: z.number().int().min(-999999999).max(999999999),
  simulate: z.boolean().optional(),
})
export type SubCountLayer = z.infer<typeof subCount>
export function subCountDimensions(
  preset: SubCountLayer['preset'],
  tone: SubCountLayer['tone'],
  size: SubCountLayer['size'],
) {
  if (tone === 'calm') {
    if (size === 'compact') {
      return preset === 'Tenun' ? { w: 356, h: 60 } : preset === 'Pita' ? { w: 340, h: 62 } : { w: 336, h: 60 }
    }
    return preset === 'Tenun' ? { w: 372, h: 94 } : preset === 'Pita' ? { w: 348, h: 94 } : { w: 344, h: 94 }
  }
  if (size === 'compact') {
    return preset === 'Tenun' ? { w: 392, h: 76 } : { w: 376, h: 76 }
  }
  return preset === 'Tenun' ? { w: 416, h: 124 } : { w: 384, h: 124 }
}
export function makeSubCount(): SubCountLayer {
  const preset = 'Pasar',
    tone = 'calm',
    size = 'standard'
  return {
    ...basic('Live Sub Count'),
    type: 'subCount',
    preset,
    tone,
    size,
    mode: 'dummy',
    channel: '@IShowSpeed',
    count: 38421904,
    gain: 1248,
    simulate: true,
    ratio: true,
    x: 1520,
    y: 42,
    ...subCountDimensions(preset, tone, size),
  }
}
const child = z.discriminatedUnion('type', [shape, text, minimapHud, objectives, subCount, media])
// Group children use scene coordinates. Moving a group translates all children.
const group = base.extend({ type: z.literal('group'), children: z.array(child).min(1).max(500) })
const layer = z.discriminatedUnion('type', [shape, text, minimapHud, objectives, subCount, media, group])

// Older v1 projects can contain retired layers, including inside groups.
function retired(value: unknown) {
  if (!value || typeof value !== 'object' || !('type' in value)) return false
  return (
    value.type === 'minimap' ||
    (value.type === 'text' && 'liveCaption' in value && value.liveCaption === true)
  )
}
function migrateLayers(layers: unknown) {
  if (!Array.isArray(layers)) return layers
  return layers.flatMap((item) => {
    if (retired(item)) return []
    if (item?.type !== 'group' || !Array.isArray(item.children) || !item.children.length) return [item]
    const children = item.children.filter((child: unknown) => !retired(child))
    return children.length ? [{ ...item, children }] : []
  })
}
export const sceneSchema = z.object({
  id,
  name: label,
  x: coord.optional(),
  y: coord.optional(),
  layers: z.preprocess(migrateLayers, z.array(layer).max(500)),
})
export const SCENE_GAP = 200
export function scenePosition(scenes: Scene[], index: number) {
  const s = scenes[index]
  return { x: s?.x ?? index * (WIDTH + SCENE_GAP), y: s?.y ?? 0 }
}
export const projectSchema = z
  .object({
    version: z.literal(1),
    name: label,
    active: id,
    scenes: z.array(sceneSchema).min(1).max(100),
  })
  .refine((p) => {
    const ids = p.scenes.flatMap((s) => [
      s.id,
      ...s.layers.flatMap((l) => (l.type === 'group' ? [l.id, ...l.children.map((c) => c.id)] : [l.id])),
    ])
    return p.scenes.some((s) => s.id === p.active) && new Set(ids).size === ids.length
  })
export type Layer = z.infer<typeof layer>
export type TextLayer = z.infer<typeof text>
export type MediaLayer = z.infer<typeof media>
export type ShapeLayer = z.infer<typeof shape>
export type Scene = z.infer<typeof sceneSchema>
export type Project = z.infer<typeof projectSchema>
export type Box = Pick<Layer, 'x' | 'y' | 'w' | 'h'>
export const uid = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('')
export const current = (p: Project) => p.scenes.find((s) => s.id === p.active)!
export const round = (v: number) => Math.round(v * 100) / 100
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function basic(name: string) {
  return {
    id: uid(),
    name,
    visible: true,
    locked: false,
    ratio: false,
    anchor: 0,
    x: 660,
    y: 390,
    w: 600,
    h: 300,
    rotation: 0,
    opacity: 100,
    shadow: { color: '#000000', opacity: 0, blur: 16, x: 0, y: 8 },
  }
}
export function makeShape(kind: Shape): ShapeLayer {
  const w = kind === 'Circle' ? 300 : 600,
    h = kind === 'Line' ? 8 : 300
  return {
    ...basic(kind),
    type: 'shape',
    kind,
    x: (WIDTH - w) / 2,
    y: (HEIGHT - h) / 2,
    w,
    h,
    ratio: kind === 'Circle',
    fill: '#9875ff',
    fillOpacity: 100,
    stroke: '#ffffff',
    thickness: 0,
    radius: 0,
  }
}
export function makeText(content = 'New text'): TextLayer {
  return {
    ...basic('Text'),
    type: 'text',
    content,
    family: 'Plus Jakarta Sans',
    x: 560,
    y: 460,
    w: 800,
    h: 160,
    size: 96,
    weight: 700,
    italic: false,
    align: 'center',
    vertical: 'center',
    lineHeight: 1.15,
    tracking: 0,
    color: '#ffffff',
    wrap: false,
    outline: '#000000',
    outlineWidth: 0,
    background: '#000000',
    backgroundOpacity: 0,
    padding: 0,
  }
}
export function cloneLayer(layer: Layer): Layer {
  return layer.type === 'group'
    ? { ...layer, id: uid(), children: layer.children.map((c) => ({ ...c, id: uid() })) }
    : { ...layer, id: uid() }
}
