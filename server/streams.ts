import type { Response } from 'express'
import type { Document, Actor, Workspace } from './database'
import type { Status, Output } from '../src/protocol'
import type { Scene } from '../src/model'

type Client = { res: Response; wid: string; uid?: string; sid?: string; expires: number }
const clients = new Set<Client>()
const pending = new Map<string, NodeJS.Timeout>()
function send(c: Client, event: string, payload: unknown) {
  if (c.res.destroyed || c.res.writableLength > 4_000_000) {
    c.res.destroy()
    clients.delete(c)
    return
  }
  c.res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n')
}
function close(c: Client) {
  send(c, 'revoked', true)
  c.res.end()
  clients.delete(c)
}
export function revoke(wid: string, uid?: string) {
  for (const c of clients) if (c.wid === wid && (!uid || uid === c.uid)) close(c)
}
export function logout(sid: string) {
  for (const c of clients) if (c.sid === sid) close(c)
}
function broadcast(wid: string, event: string, value: unknown, output = false) {
  for (const c of clients) if (c.wid === wid && !!c.uid !== output) send(c, event, value)
}
function count(wid: string) {
  return [...clients].filter((c) => c.wid === wid && !c.uid).length
}
function presence(wid: string) {
  broadcast(wid, 'presence', count(wid))
}
function connect(res: Response, w: Workspace, actor?: Actor, sessionExpiry?: number) {
  const c = {
    res,
    wid: w.id,
    uid: actor?.user.id,
    sid: actor?.sid,
    expires: Math.min(w.expires || Infinity, sessionExpiry || Infinity),
  }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  })
  res.flushHeaders()
  res.write('retry: 1500\n\n')
  clients.add(c)
  res.on('close', () => {
    clients.delete(c)
    if (!c.uid) presence(w.id)
  })
  presence(w.id)
  return c
}
export function watch(res: Response, a: Actor, d: Document, expires: number) {
  const c = connect(res, a, a, expires)
  send(c, 'change', { version: d.version })
}
export function render(res: Response, w: Workspace, d: Document) {
  const c = connect(res, w)
  send(c, 'scene', output(d))
}
export function rotate(wid: string) {
  for (const c of clients) if (c.wid === wid && !c.uid) close(c)
  broadcast(wid, 'credentials', true)
}
function visible(scene: Scene | null) {
  if (!scene) return null
  return {
    ...scene,
    layers: scene.layers
      .filter((l) => l.visible)
      .map((l) => (l.type === 'group' ? { ...l, children: l.children.filter((c) => c.visible) } : l)),
  }
}
function output(d: Document): Output {
  return { scene: d.hidden ? null : visible(d.published), version: d.revision, now: Date.now() }
}
export function change(wid: string, d: Document, publish: boolean, client = '') {
  broadcast(wid, 'change', { version: d.version, client })
  if (!publish) return
  clearTimeout(pending.get(wid))
  pending.delete(wid)
  broadcast(wid, 'scene', output(d), true)
}
export function motion(wid: string, d: Document, scene: Scene) {
  broadcast(
    wid,
    'scene',
    { scene: visible(scene), version: d.revision, now: Date.now(), transient: true },
    true,
  )
  clearTimeout(pending.get(wid))
  pending.set(
    wid,
    setTimeout(() => {
      pending.delete(wid)
      broadcast(wid, 'scene', output(d), true)
    }, 1300),
  )
}
export function report(wid: string, status: Status) {
  broadcast(wid, 'playback', status)
}
setInterval(() => {
  for (const c of clients) {
    if (c.expires <= Date.now()) close(c)
    else c.res.write(': ping\n\n')
  }
}, 12000).unref()
