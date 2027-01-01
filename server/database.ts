import { PGlite, type Transaction } from '@electric-sql/pglite'
import { once } from 'node:events'
import { mkdir, realpath } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { parseCookie } from 'cookie'
import type { Request } from 'express'
import type { Member } from '../src/protocol'
import { projectSchema, sceneSchema, type Project, type Scene } from '../src/model'
import { requireThat } from './requireThat'

export const data = resolve(process.env.DATA_DIR || '.layercast')
export const secret = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const id = randomUUID
export { requireThat }
export type Workspace = { id: string; owner: string; token: string; expires: number | null }
export type Document = {
  draft: Project
  published: Scene | null
  hidden: boolean
  version: number
  revision: number
}
export type Actor = Workspace & { user: Member; sid: string }

// PGlite can open the same files twice, even before the HTTP port is bound.
// The OS releases this local address on exit, including after a crash.
async function lockDataDirectory() {
  if (process.platform !== 'win32' && process.platform !== 'linux') return
  const directory = await realpath(data)
  const windows = process.platform === 'win32'
  const key = digest(windows ? directory.toLowerCase() : directory)
  const address = (windows ? '\\\\.\\pipe\\layercast-' : '\0layercast-') + key
  const lock = createServer((socket) => socket.destroy())
  try {
    await once(lock.listen(address), 'listening')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    throw new Error('Layercast is already using ' + directory + '. Stop the other server or set DATA_DIR.')
  }
  lock.unref()
}

export const db = await (async () => {
  await mkdir(data, { recursive: true, mode: 0o700 })
  await lockDataDirectory()
  const pg = new PGlite(resolve(data, 'postgres'))
  await pg.exec(`
    create table if not exists users(id text primary key,name text unique not null,password text);
    create table if not exists workspaces(id text primary key,owner text references users on delete cascade,
      token text unique not null,expires double precision,created timestamptz default now());
    create table if not exists sessions(sid text primary key,uid text references users on delete cascade,
      expires double precision not null,scope text references workspaces on delete cascade);
    create table if not exists members(wid text references workspaces on delete cascade,
      uid text references users on delete cascade,role text not null,publish boolean,upload boolean,primary key(wid,uid));
    create table if not exists invites(id text primary key,wid text references workspaces on delete cascade,
      hash text unique not null,role text,publish boolean,upload boolean,expires double precision,pair boolean);
    create table if not exists documents(wid text primary key references workspaces on delete cascade,
      draft jsonb not null,published jsonb,hidden boolean default false,version int default 1,revision int default 0,updated timestamptz default now());
    create table if not exists assets(id text primary key,wid text references workspaces on delete cascade,
      name text,mime text,size int,width int,height int,uploaded timestamptz default now(),author text,path text unique);
    create table if not exists activity(wid text references workspaces on delete cascade,name text,action text,target text,created timestamptz default now());
    do $$ begin create role layercast_app nologin; exception when duplicate_object then null; end $$;
    grant select,insert,update,delete on documents,assets,activity to layercast_app;
  `)
  for (const table of ['documents', 'assets', 'activity']) {
    await pg.exec(`alter table ${table} enable row level security;
      drop policy if exists scoped on ${table};
      create policy scoped on ${table} to layercast_app using (wid=current_setting('app.wid',true))
      with check (wid=current_setting('app.wid',true));`)
  }
  return pg
})()
export async function one<T>(tx: Transaction, sql: string, args: unknown[] = []) {
  return (await tx.query<T>(sql, args)).rows[0] as T | undefined
}
export async function scope(tx: Transaction, wid: string) {
  await tx.query("select set_config('app.wid',$1,true)", [wid])
  await tx.exec('set local role layercast_app')
}
export async function document(tx: Transaction, wid: string) {
  await scope(tx, wid)
  const d = await one<Document>(tx, 'select * from documents where wid=$1', [wid])
  requireThat(d, 404, 'Workspace unavailable')
  d.draft = projectSchema.parse(d.draft)
  if (d.published) d.published = sceneSchema.parse(d.published)
  return d
}
export async function activity(tx: Transaction, a: Actor, action: string, target = '') {
  await tx.query('insert into activity(wid,name,action,target) values($1,$2,$3,$4)', [
    a.id,
    a.user.name,
    action,
    target.slice(0, 240),
  ])
}
export function cookies(req: Request) {
  return parseCookie(req.headers.cookie || '')
}
export async function account(tx: Transaction, req: Request, wid?: string) {
  const c = cookies(req)
  const session = (wid && c['pair_' + wid]) || c.layercast
  if (!session) return
  return one<{ uid: string; name: string; sid: string; scope: string | null }>(
    tx,
    'select uid,name,sid,scope from sessions join users on uid=id where sid=$1 and expires>$2 and (scope is null or scope=$3)',
    [digest(session), Date.now(), wid || null],
  )
}
export async function actor(tx: Transaction, req: Request, wid: string): Promise<Actor> {
  const u = await account(tx, req, wid)
  requireThat(u, 401, 'Sign in or pair this device again')
  const w = await one<Workspace & Omit<Member, 'name' | 'id'>>(
    tx,
    'select w.*,role,publish,upload from workspaces w join members m on w.id=m.wid where w.id=$1 and m.uid=$2 and (w.expires is null or w.expires>$3)',
    [wid, u.uid, Date.now()],
  )
  requireThat(w, 403, 'Workspace expired or access revoked')
  return {
    id: w.id,
    owner: w.owner,
    token: w.token,
    expires: w.expires,
    sid: u.sid,
    user: { name: u.name, id: u.uid, role: w.role, publish: w.publish, upload: w.upload },
  }
}
export async function source(tx: Transaction, token: string) {
  const w = await one<Workspace>(
    tx,
    'select * from workspaces where token=$1 and (expires is null or expires>$2)',
    [token, Date.now()],
  )
  requireThat(w, 404, 'Unknown output')
  return w
}
