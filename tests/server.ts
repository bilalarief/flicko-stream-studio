import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export default async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'layercast-test-'))
  process.env.DATA_DIR = dir
  for (const key of ['PUBLIC_ORIGIN', 'OWNER_SETUP_CODE', 'S3_BUCKET']) delete process.env[key]
  const { createApp } = await import('../server/app')
  const { db } = await import('../server/database')
  const { app, dispose } = await createApp(true, true, async (page) => {
    await page.context().route('**/*', route => route.abort())
    await page.route('https://youtube.com/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" },
        body: '<body><script>if (top === self) document.body.style.background = "lime"</script></body>',
      }),
    )
  })
  const server = app.listen(5174, '127.0.0.1')
  return async () => {
    server.close()
    server.closeAllConnections()
    await dispose()
    await db.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
