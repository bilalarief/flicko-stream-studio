import { Router, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { scrypt, timingSafeEqual } from 'node:crypto'
import type { Transaction } from '@electric-sql/pglite'
import { z } from 'zod'
import {
  account,
  actor,
  activity,
  cookies,
  db,
  digest,
  id,
  one,
  requireThat,
  scope,
  secret,
  type Actor,
} from './database'
import { logout, revoke, rotate } from './streams'
import { sampleProject } from '../src/samples'
import { current } from '../src/model'
import type { Access } from '../src/protocol'

export const accounts = Router()
const minute = 60000,
  day = 1440 * minute
const access = z
  .object({ role: z.enum(['moderator', 'viewer']), upload: z.boolean(), publish: z.boolean() })
  .transform((v) => (v.role === 'viewer' ? { ...v, upload: false, publish: false } : v))
const credentials = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,40}$/),
  password: z.string().min(12).max(256),
  code: z.string().max(128).optional(),
  invite: z.string().max(128).optional(),
})
const authLimit = rateLimit({
  windowMs: 10 * minute,
  limit: 30,
  message: { error: 'Too many attempts. Try again in ten minutes.' },
})
const hash = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
async function session(tx: Transaction, res: Response, uid: string, wid?: string, ttl = 7 * day) {
  const key = secret()
  await tx.query('insert into sessions values ($1,$2,$3,$4)', [
    digest(key),
    uid,
    Date.now() + ttl,
    wid || null,
  ])
  res.cookie(wid ? 'pair_' + wid : 'layercast', key, {
    httpOnly: true,
    secure: process.env.PUBLIC_ORIGIN?.startsWith('https:') || false,
    sameSite: 'lax',
    maxAge: ttl,
    path: '/',
  })
}
async function member(tx: Transaction, wid: string, uid: string, rights: Access) {
  await tx.query('insert into members values ($1,$2,$3,$4,$5)', [
    wid,
    uid,
    rights.role,
    rights.publish,
    rights.upload,
  ])
}
async function createWorkspace(tx: Transaction, owner: string, name: string, demo = false) {
  const wid = id(),
    project = sampleProject()
  project.name = name
  await tx.query('insert into workspaces(id,owner,token,expires) values($1,$2,$3,$4)', [
    wid,
    owner,
    secret(),
    demo ? Date.now() + 60 * minute : null,
  ])
  await member(tx, wid, owner, { role: 'owner', publish: true, upload: true })
  await scope(tx, wid)
  await tx.query('insert into documents(wid,draft,published,revision) values($1,$2,$3,$4)', [
    wid,
    project,
    demo ? current(project) : null,
    demo ? 1 : 0,
  ])
  return wid
}
type Invite = Access & { wid: string; id: string; pair: boolean }
async function takeInvite(tx: Transaction, key: string, pair = false) {
  const invitation = await one<Invite>(
    tx,
    'delete from invites where hash=$1 and expires>$2 and pair=$3 returning *',
    [digest(key), Date.now(), pair],
  )
  requireThat(invitation, 400, 'Link is invalid, expired or already used')
  return invitation
}
accounts.get('/account', async (req, res) => {
  const result = await db.transaction(async (tx) => {
    const user = await account(tx, req)
    const setup = !(await one(tx, 'select id from users where password is not null limit 1'))
    if (!user) return { setup, needsCode: !!process.env.OWNER_SETUP_CODE }
    const workspaces = (
      await tx.query(
        "select wid as id,role,draft->>'name' as name from members join documents using(wid) where uid=$1",
        [user.uid],
      )
    ).rows
    return { name: user.name, workspaces }
  })
  res.json(result)
})
accounts.post('/register', authLimit, async (req, res) => {
  const { name, password, invite, code } = credentials.parse(req.body)
  const salt = secret(),
    key = await hash(password, salt)
  const result = await db.transaction(async (tx) => {
    const invitation = invite ? await takeInvite(tx, invite) : null
    if (!invitation) {
      requireThat(
        !(await one(tx, 'select id from users where password is not null limit 1')),
        403,
        'Ask the owner for an invitation',
      )
      if (process.env.OWNER_SETUP_CODE)
        requireThat(code === process.env.OWNER_SETUP_CODE, 403, 'Incorrect setup code')
      else
        requireThat(
          !process.env.PUBLIC_ORIGIN &&
            ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || ''),
          403,
          'Configure OWNER_SETUP_CODE on the host',
        )
    }
    requireThat(!(await one(tx, 'select id from users where name=$1', [name])), 409, 'Name already taken')
    const uid = id()
    await tx.query('insert into users values($1,$2,$3)', [uid, name, salt + ':' + key.toString('hex')])
    await session(tx, res, uid)
    if (invitation) {
      await member(tx, invitation.wid, uid, invitation)
      return invitation.wid
    }
    return createWorkspace(tx, uid, 'My Stream')
  })
  res.json({ id: result })
})
accounts.post('/login', authLimit, async (req, res) => {
  const { name, password, invite } = credentials.parse(req.body)
  const user = (
    await db.query<{ id: string; password: string }>(
      'select id,password from users where name=$1 and password is not null',
      [name],
    )
  ).rows[0]
  const [salt, stored] = user?.password.split(':') || [secret(), '']
  const key = await hash(password, salt)
  requireThat(user && timingSafeEqual(key, Buffer.from(stored, 'hex')), 401, 'Incorrect username or password')
  const wid = await db.transaction(async (tx) => {
    await session(tx, res, user.id)
    if (!invite) return
    const inv = await takeInvite(tx, invite)
    requireThat(
      !(await one(tx, 'select 1 from members where wid=$1 and uid=$2', [inv.wid, user.id])),
      409,
      'Already a member',
    )
    await member(tx, inv.wid, user.id, inv)
    return inv.wid
  })
  res.json({ id: wid })
})
accounts.post('/logout', async (req, res) => {
  const sid = digest(cookies(req).layercast || '')
  await db.query('delete from sessions where sid=$1', [sid])
  logout(sid)
  res.clearCookie('layercast').json({})
})
accounts.post('/workspaces', async (req, res) => {
  const wid = await db.transaction(async (tx) => {
    const u = await account(tx, req)
    requireThat(u && (await one(tx, 'select id from workspaces where owner=$1 and expires is null', [u.uid])))
    return createWorkspace(tx, u.uid, z.string().trim().min(1).max(120).parse(req.body.name))
  })
  res.json({ id: wid })
})
accounts.post('/demo', rateLimit({ windowMs: 60 * minute, limit: 10 }), async (_req, res) => {
  const wid = await db.transaction(async (tx) => {
    const n = await one<{ count: number }>(
      tx,
      'select count(*)::int from workspaces where expires is not null',
    )
    requireThat(n && n.count < 100, 429, 'Demo capacity reached')
    const uid = id()
    await tx.query('insert into users values($1,$2,null)', [uid, 'Guest ' + uid.slice(0, 10)])
    const wid = await createWorkspace(tx, uid, 'Demo studio', true)
    await tx.exec('reset role')
    await session(tx, res, uid, wid, 60 * minute)
    return wid
  })
  res.json({ id: wid })
})
accounts.post('/pair', authLimit, async (req, res) => {
  const wid = await db.transaction(async (tx) => {
    const inv = await takeInvite(tx, z.string().max(128).parse(req.body.key), true)
    const uid = id()
    await tx.query('insert into users values($1,$2,null)', [uid, 'Phone ' + uid.slice(0, 8)])
    await member(tx, inv.wid, uid, inv)
    await session(tx, res, uid, inv.wid, 8 * 60 * minute)
    return inv.wid
  })
  res.json({ id: wid })
})
accounts.get('/w/:wid/manage', async (req, res) => {
  const details = await db.transaction(async (tx) => {
    const a = await actor(tx, req, req.params.wid)
    const members =
      a.user.role === 'owner'
        ? (
            await tx.query(
              'select uid as id,name,role,upload,publish from members join users on id=uid where wid=$1',
              [a.id],
            )
          ).rows
        : []
    const pending =
      a.user.role === 'owner'
        ? (
            await tx.query(
              "select id,case when pair then 'phone' else role end role,expires from invites where wid=$1 and expires>$2",
              [a.id, Date.now()],
            )
          ).rows
        : []
    await scope(tx, a.id)
    const log = (
      await tx.query('select name,action,target,created from activity order by created desc limit 100')
    ).rows
    const assets = (
      await tx.query(
        'select id,name,mime,size,width,height,uploaded,author from assets order by uploaded desc',
      )
    ).rows
    return { members, pending, log, assets }
  })
  res.json(details)
})
accounts.post('/w/:wid/manage', async (req, res) => {
  const cmd = z.enum(['rotate', 'invite', 'pair', 'cancel', 'remove', 'permissions']).parse(req.body.action)
  let affected = '',
    key = ''
  const wid = await db.transaction(async (tx) => {
    const a: Actor = await actor(tx, req, req.params.wid)
    requireThat(
      a.user.role === 'owner' && (!a.expires || ['pair', 'cancel', 'remove', 'rotate'].includes(cmd)),
    )
    let target = ''
    if (cmd === 'rotate') {
      await tx.query('update workspaces set token=$1 where id=$2', [secret(), a.id])
    } else if (cmd === 'pair' || cmd === 'invite') {
      key = secret()
      const pair = cmd === 'pair'
      if (a.expires) {
        const count = await one<{ total: number }>(
          tx,
          'select ((select count(*) from members where wid=$1)+(select count(*) from invites where wid=$1))::int total',
          [a.id],
        )
        requireThat(count && count.total < 5, 429, 'Demo pairing limit reached')
      }
      const rights = pair ? { role: 'moderator', upload: true, publish: true } : access.parse(req.body)
      target = pair ? 'Phone' : rights.role
      await tx.query('insert into invites values($1,$2,$3,$4,$5,$6,$7,$8)', [
        id(),
        a.id,
        digest(key),
        rights.role,
        rights.publish,
        rights.upload,
        Date.now() + (pair ? 5 * minute : day),
        pair,
      ])
    } else if (cmd === 'cancel') {
      await tx.query('delete from invites where id=$1 and wid=$2', [req.body.id, a.id])
    } else {
      affected = z.string().uuid().parse(req.body.id)
      const user = await one<{ name: string }>(
        tx,
        "select name from members join users on uid=id where wid=$1 and uid=$2 and role<>'owner'",
        [a.id, affected],
      )
      requireThat(user)
      target = user.name
      if (cmd === 'remove') await tx.query('delete from members where wid=$1 and uid=$2', [a.id, affected])
      else {
        const rights = access.parse(req.body)
        await tx.query('update members set role=$3,publish=$4,upload=$5 where wid=$1 and uid=$2', [
          a.id,
          affected,
          rights.role,
          rights.publish,
          rights.upload,
        ])
      }
    }
    await scope(tx, a.id)
    await activity(tx, a, cmd, target)
    return a.id
  })
  if (affected) revoke(wid, affected)
  if (cmd === 'rotate') rotate(wid)
  res.json({ key })
})
