import { create } from 'zustand'
import { current, uid, type Project } from './model'
import type { Snapshot, Status } from './protocol'
import { clock } from './media'
import { get, notify, replayScene, set, useEditor } from './store'
import { subscribeWorkspace, supabaseApi, supabaseEnabled } from './supabaseBackend'

export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  if (supabaseEnabled) return supabaseApi<T>(path, body, method)
  const binary = body instanceof File
  const opening = /^\/(demo|pair|account|w\/[a-f0-9-]+)$/.test(path)
  const controller = new AbortController()
  const timeout = opening ? setTimeout(() => controller.abort(), 15000) : undefined
  try {
    const response = await fetch('/api' + path, {
      method,
      signal: controller.signal,
      headers: {
        'X-Layercast': '1',
        ...(body ? { 'Content-Type': binary ? body.type : 'application/json' } : {}),
      },
      body: binary ? body : JSON.stringify(body),
    })
    const result = await response.json().catch(() => ({}))
    if (controller.signal.aborted) throw new Error('Timeout')
    if (!response.ok)
      throw new HttpError(result.error || 'Request failed (' + response.status + ')', response.status)
    return result as T
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error('The server took too long to open this workspace. Check your connection and reload.')
    throw error
  } finally {
    clearTimeout(timeout)
  }
}
export const workspaceId = location.pathname.match(/^\/(?:studio|mobile)\/([a-f0-9-]+)$/)?.[1]
export const base = '/w/' + workspaceId
type Room = {
  state?: Snapshot
  connected: boolean
  live: boolean
  pending: boolean
  conflict: string
  denied: string
  outputs: number
  settings: boolean
  confirmLive: boolean
  playback: Record<string, Status>
}
export const useRoom = create<Room>(() => ({
  connected: false,
  live: false,
  pending: false,
  conflict: '',
  denied: '',
  outputs: 0,
  settings: false,
  confirmLive: false,
  playback: {},
}))
export const room = useRoom.getState,
  update = useRoom.setState
const client = uid()
let applying = false,
  busy = false,
  dirty = false,
  queued = false,
  request: ReturnType<typeof setTimeout> | undefined
let refreshing = false,
  wanted = 0,
  lastMotion = 0
function reset(s: Snapshot) {
  applying = true
  const selection = !room().state
    ? current(s.draft)
        .layers.slice(0, 1)
        .map((l) => l.id)
    : get().selection.filter((id) => current(s.draft).layers.some((l) => l.id === id))
  set({ project: s.draft, selection, gesture: null, past: [], future: [], saved: null, clipboard: [] })
  applying = false
  clock(s.now)
  update({ state: s, live: false, pending: false, conflict: '', denied: '' })
}
function failure(e: unknown) {
  const message = e instanceof Error ? e.message : 'Connection unavailable'
  if (e instanceof HttpError && (e.status === 401 || e.status === 403) && !room().state)
    update({ denied: message })
  else update({ conflict: message, live: false, pending: false })
}
export async function refresh(force = false) {
  if (refreshing) return
  refreshing = true
  try {
    const s = await api<Snapshot>(base)
    if (!force && (dirty || busy || get().gesture)) {
      if (s.version > (room().state?.version || 0))
        failure(new Error('Concurrent edit. Your copy has been kept locally in this tab.'))
      return
    }
    if (force || s.version >= (room().state?.version || 0)) {
      if (s.version !== room().state?.version || force) {
        dirty = queued = false
        reset(s)
      } else update({ state: s })
    }
  } catch (e) {
    failure(e)
  } finally {
    refreshing = false
    if (room().state && !room().conflict && !busy && wanted > room().state!.version) void refresh()
  }
}
async function push() {
  const r = room()
  if (!r.state || busy || r.conflict || get().gesture || (!dirty && !queued)) return
  busy = true
  const publish = queued
  dirty = queued = false
  const mode = publish ? 'publish' : r.live ? 'live' : 'draft'
  try {
    const submitted = get().project
    const s = await api<Snapshot>(base + '/state', {
      version: r.state.version,
      project: submitted,
      mode,
      client,
    })
    if (mode !== 'draft' && !get().gesture && get().project === submitted) {
      applying = true
      set({ project: s.draft })
      applying = false
    }
    if (s.version >= (room().state?.version || 0)) update({ state: s, pending: dirty || queued })
    if (publish) notify(s.hidden ? 'Published • output remains hidden' : 'Scene published')
  } catch (e) {
    dirty = true
    failure(e)
  } finally {
    busy = false
    if (!room().conflict) {
      if (wanted > (room().state?.version || 0)) void refresh()
      else if (dirty || queued) void push()
    }
  }
}
export function publish() {
  if (!room().state?.user.publish || room().conflict) return
  queued = true
  update({ pending: true })
  void push()
}
export function retry() {
  update({ conflict: '', pending: true })
  dirty = true
  void push()
}
export function liveMode() {
  if (room().live) {
    update({ live: false, confirmLive: false })
    return
  }
  update({ confirmLive: true })
}
export function confirmGoLive() {
  update({ live: true, confirmLive: false })
  replayScene()
  publish()
}
export async function emergency() {
  const state = room().state
  if (!state) return
  const mode = state.hidden ? 'restore' : 'hide'
  try {
    const s = await api<Snapshot>(base + '/state', { mode, version: state.version, client })
    update({ state: s, live: false })
    if (s.version > state.version + 1 && !busy && !dirty) await refresh(true)
    notify(s.hidden ? 'Output hidden' : 'Output restored')
  } catch (e) {
    notify(e instanceof Error ? e.message : 'Could not change output')
  }
}
function changed(project: Project) {
  const r = room()
  if (applying || !r.state || r.state.user.role === 'viewer' || r.conflict) return
  if (get().gesture) {
    if (r.live && !r.state.hidden && !busy && performance.now() - lastMotion > 85) {
      lastMotion = performance.now()
      void api(base + '/state', { project, mode: 'motion', client, version: r.state.version }).catch(() => {})
    }
    return
  }
  dirty = true
  update({ pending: true })
  clearTimeout(request)
  request = setTimeout(push, r.live ? 55 : 240)
}
export function connect() {
  void refresh(true)
  const unsubscribe = useEditor.subscribe((s, prev) => {
    if (s.project !== prev.project || (prev.gesture && !s.gesture)) changed(s.project)
  })
  function unload(e: BeforeUnloadEvent) {
    if (dirty || queued || busy || room().conflict) e.preventDefault()
  }
  window.addEventListener('beforeunload', unload)
  if (supabaseEnabled && workspaceId) {
    const closeSub = subscribeWorkspace(workspaceId, {
      onOpen: () => {
        update({ connected: true })
        if (room().state && !busy && !dirty) void refresh()
      },
      onChange: (version) => {
        wanted = Math.max(version, wanted)
        if (wanted > (room().state?.version || 0) && !busy) void refresh()
      },
      onPresence: (count) => update({ outputs: count }),
    })
    return () => {
      closeSub()
      unsubscribe()
      clearTimeout(request)
      window.removeEventListener('beforeunload', unload)
    }
  }
  const stream = new EventSource('/api' + base + '/events')
  stream.onopen = () => {
    update({ connected: true })
    if (room().state && !busy && !dirty) void refresh()
  }
  stream.onerror = () => {
    update({ connected: false, outputs: 0, live: false })
    if (stream.readyState === EventSource.CLOSED) update({ denied: 'Session closed. Sign in or pair again.' })
  }
  stream.addEventListener('change', (e) => {
    const info = JSON.parse(e.data)
    if (info.client === client) return
    wanted = Math.max(info.version, wanted)
    if (wanted > (room().state?.version || 0) && !busy) void refresh()
  })
  stream.addEventListener('presence', (e) =>
    update({ outputs: Number(e.data), ...(!Number(e.data) ? { playback: {} } : {}) }),
  )
  stream.addEventListener('credentials', () => void refresh())
  stream.addEventListener('playback', (e) => {
    const status: Status = JSON.parse(e.data)
    update({ playback: { ...room().playback, [status.id]: status } })
  })
  stream.addEventListener('revoked', () => {
    stream.close()
    update({
      state: undefined,
      denied: 'Access changed or session expired. Reopen this workspace to verify your permissions.',
    })
  })
  return () => {
    stream.close()
    unsubscribe()
    clearTimeout(request)
    window.removeEventListener('beforeunload', unload)
  }
}
