import { create } from 'zustand'
import { basic, cloneLayer, current, SCENE_GAP, scenePosition, uid, WIDTH, type Layer, type Project, type Scene } from './model'
import { now } from './media'
import { bounds, translate, union } from './geometry'
import { sampleProject } from './samples'
import { read, write } from './storage'

type Frame = { project: Project; selection: string[] }
type State = Frame & {
  past: Frame[]
  future: Frame[]
  merge: string | null
  gesture: Frame | null
  clipboard: Layer[]
  saved: Project | null
  warning: boolean
  notice: string
  tool: 'pointer' | 'hand'
  grid: boolean
  safe: boolean
  magnet: boolean
  deleteId?: string
  dialog: 'shortcuts' | 'deleteScene' | null
}

const shared = /^\/(studio|mobile)\//.test(location.pathname)
const saved = shared ? null : read('saved')
const project = (shared ? null : read('draft')) ?? saved ?? sampleProject()
export const useEditor = create<State>(() => ({
  project,
  selection: current(project)
    .layers.slice(0, 1)
    .map((l) => l.id),
  past: [],
  future: [],
  merge: null,
  gesture: null,
  clipboard: [],
  saved,
  warning: false,
  notice: '',
  tool: 'pointer',
  grid: false,
  safe: false,
  magnet: true,
  dialog: null,
}))
export const get = useEditor.getState,
  set = useEditor.setState
const frame = (): Frame => ({ project: get().project, selection: get().selection })
const append = (items: Frame[], f: Frame) => [...items.slice(-99), f]
const valid = (p: Project, selection: string[]) =>
  selection.filter((id) => current(p).layers.some((l) => l.id === id))
export const scene = () => current(get().project)
export const selected = () => scene().layers.filter((l) => get().selection.includes(l.id))
export const editable = () => selected().filter((l) => !l.locked)
export function select(selection: string[]) {
  set({ selection, merge: null })
}
export function endEdit() {
  set({ merge: null })
}
let timer: number
export function notify(notice: string) {
  clearTimeout(timer)
  set({ notice })
  timer = window.setTimeout(() => set({ notice: '' }), 2600)
}
function persist(save = false) {
  if (shared) return
  try {
    write(get().project, save)
    set({ warning: false })
    if (save) {
      set({ saved: get().project })
      notify('Project saved locally')
    }
  } catch {
    set({ warning: true })
  }
}
export const save = () => persist(true)
export function commit(project: Project, selection = get().selection, merge: string | null = null) {
  const s = get()
  if (s.gesture) return
  const past = merge && s.merge === merge ? s.past : append(s.past, frame())
  set({ project, selection: valid(project, selection), past, future: [], merge })
  persist()
}
export function restore() {
  if (shared) return
  const saved = read('saved')
  if (!saved) return notify('No saved project found')
  commit(saved, [])
  set({ saved })
  notify('Restored local save')
}
export function history(redo = false) {
  const { past, future, gesture } = get()
  const next = (redo ? future : past).at(-1)
  if (!next || gesture) return
  set({
    ...next,
    past: redo ? append(past, frame()) : past.slice(0, -1),
    future: redo ? future.slice(0, -1) : append(future, frame()),
    merge: null,
  })
  persist()
}
function withLayers(layers: Layer[], project = get().project): Project {
  return { ...project, scenes: project.scenes.map((s) => (s.id === project.active ? { ...s, layers } : s)) }
}
export function begin() {
  set({ gesture: frame(), merge: null })
}
export function transient(layers: Layer[]) {
  const { gesture } = get()
  if (gesture) set({ project: withLayers(layers, gesture.project) })
}
export function transientScenePos(id: string, x: number, y: number) {
  const { gesture } = get()
  if (!gesture) return
  set({
    project: {
      ...gesture.project,
      scenes: gesture.project.scenes.map((s) => (s.id === id ? { ...s, x, y } : s)),
    },
  })
}
export function finish(cancel = false) {
  const { gesture, project, past } = get()
  if (!gesture) return
  if (cancel || project === gesture.project) return set({ ...gesture, gesture: null })
  set({ gesture: null, past: append(past, gesture), future: [] })
  persist()
}
export function patch(id: string, patch: Partial<Layer>, key?: string) {
  const layers = scene().layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l))
  commit(withLayers(layers), get().selection, key && id + key)
}
export function showLayer(layer: Layer) {
  patch(
    layer.id,
    layer.entrance ? { visible: true, entrance: { ...layer.entrance, cue: uid() } } : { visible: true },
  )
}
export function toggleLayer(layer: Layer) {
  if (layer.visible) patch(layer.id, { visible: false })
  else showLayer(layer)
}
export function insert(layers: Layer[]) {
  if (!layers.length) return
  if (scene().layers.length + layers.length > 500) return notify('Scene layer limit reached')
  commit(
    withLayers([...layers, ...scene().layers]),
    layers.map((l) => l.id),
  )
  set({ tool: 'pointer' })
}
export function remove() {
  const ids = editable().map((l) => l.id)
  if (ids.length) commit(withLayers(scene().layers.filter((l) => !ids.includes(l.id))), [])
}
export function copy() {
  set({ clipboard: selected() })
}
export function duplicate(source = selected()) {
  insert(
    source.map((l) => ({
      ...translate(cloneLayer(l), 32, 32),
      name: l.name.slice(0, 115) + ' copy',
      locked: false,
    })),
  )
}
export function nudge(dx: number, dy: number) {
  const ids = editable().map((l) => l.id)
  if (ids.length)
    commit(
      withLayers(scene().layers.map((l) => (ids.includes(l.id) ? translate(l, dx, dy) : l))),
      ids,
      'nudge',
    )
}
export function reorder<T>(list: T[], from: number, to: number) {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
export function moveLayer(from: number, to: number) {
  const { layers } = scene()
  if (from !== to && to >= 0 && to < layers.length && !layers[from].locked)
    commit(withLayers(reorder(layers, from, to)))
}
export function group() {
  const items = selected()
  if (items.length < 2 || items.some((l) => l.locked || l.type === 'group')) return
  const group: Layer = {
    ...basic('Group'),
    ...union(items.map(bounds)),
    type: 'group',
    children: items.filter((l) => l.type !== 'group'),
  }
  const layers = scene().layers.flatMap((l): Layer[] =>
    l === items[0] ? [group] : items.includes(l) ? [] : [l],
  )
  commit(withLayers(layers), [group.id])
}
export function ungroup() {
  const [g] = selected()
  if (!g || g.locked || g.type !== 'group') return
  if (scene().layers.length + g.children.length > 501) return notify('Scene layer limit reached')
  const children = g.children.map((c) => ({ ...c, visible: g.visible && c.visible }))
  commit(
    withLayers(scene().layers.flatMap((l) => (l === g ? children : [l]))),
    children.map((c) => c.id),
  )
}
function replayLayer<T extends Layer>(l: T): T {
  let next: Layer = l.entrance ? { ...l, entrance: { ...l.entrance, cue: uid() } } : l
  if (next.type === 'objectives') next = { ...next, listCue: uid() }
  if (next.type === 'media' && (next.playing || next.autoplay))
    next = { ...next, playing: true, position: 0, at: now() }
  if (next.type === 'group') next = { ...next, children: next.children.map(replayLayer) }
  return next as T
}
export function replayScene(id = get().project.active) {
  if (get().gesture) return
  const p = get().project
  const scenes = p.scenes.map((s) => (s.id === id ? { ...s, layers: s.layers.map(replayLayer) } : s))
  set({ project: { ...p, scenes }, merge: null })
  persist()
}
export function switchScene(id: string) {
  if (get().gesture) return
  const p = get().project
  const scenes =
    id === p.active ? p.scenes : p.scenes.map((s) => (s.id === id ? { ...s, layers: s.layers.map(replayLayer) } : s))
  set({ project: { ...p, active: id, scenes }, selection: [], merge: null })
  persist()
}
export function addScene(source?: Scene) {
  const p = get().project
  if (p.scenes.length >= 100) return notify('Scene limit reached')
  const rightEdge = p.scenes.reduce(
    (max, _, i) => Math.max(max, scenePosition(p.scenes, i).x + WIDTH),
    -SCENE_GAP,
  )
  const sourceIndex = source ? p.scenes.findIndex((s) => s.id === source.id) : -1
  const next = {
    id: uid(),
    name: source ? source.name.slice(0, 115) + ' copy' : 'Scene ' + (p.scenes.length + 1),
    x: rightEdge + SCENE_GAP,
    y: sourceIndex >= 0 ? scenePosition(p.scenes, sourceIndex).y : 0,
    layers: source ? source.layers.map(cloneLayer) : [],
  }
  commit({ ...p, scenes: [...p.scenes, next], active: next.id }, [])
}
export function deleteScene() {
  const p = get().project,
    scenes = p.scenes.filter((s) => s.id !== get().deleteId)
  if (scenes.length)
    commit({ ...p, scenes, active: p.active === get().deleteId ? scenes[0].id : p.active }, [])
}
