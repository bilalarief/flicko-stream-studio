import { createServer, type Server } from 'node:http'
import { spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr === 'object')
  return 'http://127.0.0.1:' + addr.port
}

// Exercise the S3 adapter against an isolated HTTP fixture. No cloud credentials.
const objects = new Map<string, Buffer>()
const bucket = createServer(async (req, res) => {
  const path = req.url!.split('?')[0]
  if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256') || !path.startsWith('/test-bucket/')) {
    res.writeHead(403).end()
    return
  }
  if (req.method === 'PUT') {
    const parts: Buffer[] = []
    for await (const part of req) parts.push(part)
    objects.set(path, Buffer.concat(parts))
    res.writeHead(200).end()
  } else if (req.method === 'DELETE') {
    objects.delete(path)
    res.writeHead(204).end()
  } else if (objects.has(path)) {
    const file = objects.get(path)!
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': file.length }).end(file)
  } else res.writeHead(404).end()
})
const dir = await mkdtemp(join(tmpdir(), 'layercast-store-'))
delete process.env.PUBLIC_ORIGIN
Object.assign(process.env, {
  DATA_DIR: dir,
  S3_BUCKET: 'test-bucket',
  S3_ENDPOINT: await listen(bucket),
  AWS_ACCESS_KEY_ID: 'fixture',
  AWS_SECRET_ACCESS_KEY: 'fixture',
  AWS_REGION: 'us-east-1',
})
const { createApp } = await import('../server/app')
const { db, scope } = await import('../server/database')
const { cleanup } = await import('../server/assets')
const { app, dispose } = await createApp()
const server = createServer(app)
const url = await listen(server)
const headers = { 'x-layercast': '1' }
let saved = ''
try {
  if (process.platform === 'win32' || process.platform === 'linux') {
    const second = spawnSync(process.execPath, ['--import', 'tsx', 'server/database.ts'], {
      encoding: 'utf8',
      timeout: 15000,
    })
    assert.equal(second.status, 1, second.stderr)
    assert.match(second.stderr, /Error: Layercast is already using /)
    console.log('Second server blocked before opening PGlite')
  }
  const demo = async () => {
    const r = await fetch(url + '/api/demo', { method: 'POST', headers })
    assert.equal(r.status, 200)
    return { id: (await r.json()).id, cookie: r.headers.get('set-cookie')!.split(';')[0] }
  }
  const a = await demo(),
    b = await demo()
  saved = b.id
  const path = url + '/api/w/' + a.id + '/assets'
  const file = await readFile('public/sample.png')
  const put = await fetch(path + '?name=check.png', {
    method: 'POST',
    headers: { ...headers, cookie: a.cookie, 'Content-Type': 'image/png' },
    body: file,
  })
  assert.equal(put.status, 200)
  const asset = (await put.json()).source.split(':')[1]
  assert.equal(objects.size, 1)
  const result = await fetch(path + '/' + asset, { headers: { cookie: a.cookie } })
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), file)
  await db.transaction(async (tx) => {
    await scope(tx, b.id)
    assert.equal((await tx.query('select * from assets')).rows.length, 0)
    assert.deepEqual((await tx.query('select wid from documents')).rows, [{ wid: b.id }])
  })
  await db.query('update workspaces set expires=0 where id=$1', [a.id])
  await cleanup()
  assert.equal(objects.size, 0)
  assert.equal((await db.query('select * from workspaces where id=$1', [a.id])).rows.length, 0)
  console.log('S3 fixture upload, download, RLS isolation and demo cleanup passed')
} finally {
  server.close()
  bucket.close()
  await dispose()
  await db.close()
}
const reopened = new PGlite(join(dir, 'postgres'))
try {
  assert.equal((await reopened.query('select draft from documents where wid=$1', [saved])).rows.length, 1)
  console.log('Database reopen passed')
} finally {
  await reopened.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
