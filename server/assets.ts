import express, { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { fileTypeFromBuffer } from 'file-type'
import { imageSize } from 'image-size'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import type { Readable } from 'node:stream'
import type { Transaction } from '@electric-sql/pglite'
import { actor, activity, data, db, document, id, one, requireThat, scope, source } from './database'
import { formats, mediaIn } from '../src/media'
import type { Project, Scene } from '../src/model'
import type { Asset } from '../src/protocol'
import { revoke } from './streams'

const Bucket = process.env.S3_BUCKET
const s3 = Bucket
  ? new S3Client({
      region: process.env.AWS_REGION || 'auto',
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
    })
  : null
const local = (path: string) => resolve(data, 'objects', path)
async function put(path: string, Body: Buffer, mime: string) {
  if (s3) await s3.send(new PutObjectCommand({ Bucket, Key: path, Body, ContentType: mime }))
  else {
    await mkdir(dirname(local(path)), { recursive: true })
    await writeFile(local(path), Body, { flag: 'wx' })
  }
}
async function remove(path: string) {
  if (s3) await s3.send(new DeleteObjectCommand({ Bucket, Key: path }))
  else await rm(local(path), { force: true })
}
type Row = Asset & { path: string }
function includes(s: Scene, id: string) {
  return s.layers.some(
    (l) =>
      l.visible &&
      (l.type === 'group' ? l.children : [l]).some(
        (c) => c.visible && c.type === 'media' && c.source.startsWith('asset:' + id + ':'),
      ),
  )
}
export async function validateAssets(tx: Transaction, p: Project) {
  const refs = p.scenes.flatMap(mediaIn).filter((l) => l.source.startsWith('asset:'))
  if (!refs.length) return
  const files = (await tx.query<Row>('select id,mime from assets')).rows
  requireThat(
    refs.every((l) => files.some((f) => l.source === 'asset:' + f.id + ':' + f.mime.split('/')[0])),
    400,
    'Media belongs to another workspace or has been deleted',
  )
}
export const assets = Router()
const limit = rateLimit({ windowMs: 60000, limit: 15, message: { error: 'Upload rate exceeded' } })
assets.post(
  '/w/:wid/assets',
  limit,
  async (req, res, next) => {
    const a = await db.transaction((tx) => actor(tx, req, String(req.params.wid)))
    requireThat(a.user.upload)
    const max = a.expires ? 8 : 100
    requireThat(
      Number(req.headers['content-length']) <= max * 1024 * 1024,
      413,
      'File exceeds ' + max + ' MB',
    )
    express.raw({ type: () => true, limit: max + 'mb' })(req, res, next)
  },
  async (req, res) => {
    const wid = String(req.params.wid),
      body = req.body as Buffer
    const type = await fileTypeFromBuffer(body).catch(() => undefined)
    requireThat(
      type && formats.includes(type.mime) && type.mime === req.headers['content-type'],
      415,
      'Expected a PNG, JPEG, WebP, GIF, MP4 or WebM file',
    )
    const image = type.mime.startsWith('image')
    const name = String(req.query.name || 'media')
      .split(/[\\/]/)
      .pop()!
      .slice(0, 120)
    const meta = image
      ? imageSize(body)
      : { width: Number(req.query.width), height: Number(req.query.height) }
    requireThat(
      Number.isInteger(meta.width) &&
        Number.isInteger(meta.height) &&
        meta.width > 0 &&
        meta.height > 0 &&
        meta.width * meta.height <= 40000000,
      400,
      'Invalid media dimensions',
    )
    const asset = id(),
      path = wid + '/' + asset
    await put(path, body, type.mime)
    try {
      await db.transaction(async (tx) => {
        const a = await actor(tx, req, wid)
        requireThat(a.user.upload)
        await scope(tx, wid)
        const quota = await one<{ n: number; total: number }>(
          tx,
          'select count(*)::int n,coalesce(sum(size),0)::float8 total from assets',
        )
        requireThat(
          quota &&
            quota.n < (a.expires ? 8 : 500) &&
            quota.total + body.length <= (a.expires ? 24 : 2048) * 1024 * 1024,
          413,
          'Workspace storage limit reached',
        )
        await tx.query(
          'insert into assets(id,wid,name,mime,size,width,height,author,path) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [asset, wid, name, type.mime, body.length, meta.width, meta.height, a.user.name, path],
        )
        await activity(tx, a, 'Upload', name)
      })
    } catch (e) {
      await remove(path)
      throw e
    }
    res.json({ source: 'asset:' + asset + ':' + (image ? 'image' : 'video') })
  },
)
async function stream(req: Request, res: Response, output: boolean) {
  const asset = String(req.params.id)
  const file = await db.transaction(async (tx) => {
    const w = output
      ? await source(tx, String(req.params.token))
      : await actor(tx, req, String(req.params.wid))
    const d = await document(tx, w.id)
    if (output) requireThat(!d.hidden && d.published && includes(d.published, asset))
    return one<Row>(tx, 'select * from assets where id=$1', [asset])
  })
  requireThat(file, 404, 'Missing asset')
  res.set({ 'Accept-Ranges': 'bytes', 'Content-Type': file.mime, 'Cache-Control': 'private,no-store' })
  if (!s3) return res.sendFile(local(file.path), { dotfiles: 'allow', cacheControl: false })
  const ranges = req.range(file.size)
  if (ranges === -1 || ranges === -2 || (ranges && ranges.length !== 1)) {
    res.status(416).end()
    return
  }
  const range = ranges?.[0]
  const obj = await s3.send(
    new GetObjectCommand({
      Bucket,
      Key: file.path,
      Range: range ? 'bytes=' + range.start + '-' + range.end : undefined,
    }),
  )
  if (obj.ContentRange) res.status(206).set('Content-Range', obj.ContentRange)
  res.set('Content-Length', String(obj.ContentLength))
  const body = obj.Body as Readable
  res.on('close', () => body.destroy())
  body.on('error', () => res.destroy()).pipe(res)
}
assets.get('/w/:wid/assets/:id', (req, res) => stream(req, res, false))
assets.get('/output/:token/assets/:id', (req, res) => stream(req, res, true))
assets.delete('/w/:wid/assets/:id', async (req, res) => {
  const path = await db.transaction(async (tx) => {
    const a = await actor(tx, req, String(req.params.wid))
    requireThat(a.user.role === 'owner')
    const d = await document(tx, a.id)
    const scenes = d.published ? [...d.draft.scenes, d.published] : d.draft.scenes
    requireThat(
      !scenes.flatMap(mediaIn).some((l) => l.source.startsWith('asset:' + req.params.id + ':')),
      409,
      'Remove this asset from all scenes and the published output first',
    )
    const row = await one<Row>(tx, 'delete from assets where id=$1 returning *', [req.params.id])
    requireThat(row, 404, 'Asset missing')
    await activity(tx, a, 'Delete asset', row.name)
    return row.path
  })
  await remove(path)
  res.json({})
})
export async function cleanup() {
  const expired = (
    await db.query<{ id: string }>('select id from workspaces where expires<=$1', [Date.now()])
  ).rows
  for (const w of expired) {
    revoke(w.id)
    for (const row of (await db.query<Row>('select path from assets where wid=$1', [w.id])).rows)
      await remove(row.path)
    await db.query('delete from workspaces where id=$1', [w.id])
  }
  await db.query('delete from sessions where expires<=$1', [Date.now()])
  await db.query('delete from invites where expires<=$1', [Date.now()])
  await db.query(
    'delete from users where password is null and not exists(select 1 from sessions where uid=users.id)',
  )
}
