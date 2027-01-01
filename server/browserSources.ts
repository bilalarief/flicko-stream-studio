import { Router, type Request } from 'express'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { lookup } from 'node:dns/promises'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import ipaddr from 'ipaddr.js'
import { chromium, type Page } from 'playwright'
import { z } from 'zod'
import { actor, db, document, requireThat, source } from './database'
import { detect, mediaIn } from '../src/media'

// Resolve and pin each HTTPS connection, including redirects and subresources.
async function publicProxy() {
  const proxy = createServer((_req, res) => res.writeHead(403).end())
  proxy.on('connect', async (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    const host = req.url?.match(/^([a-z0-9.-]+):443$/i)?.[1]
    if (!host || !detect('https://' + host)) return socket.destroy()
    try {
      const { address } = await lookup(host, { family: 4 })
      if (socket.destroyed || ipaddr.parse(address).range() !== 'unicast') return socket.destroy()
      const target = connect(443, address)
      socket.on('close', () => target.destroy())
      target.on('error', () => socket.destroy())
      target.on('close', () => socket.destroy())
      target.on('connect', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) target.write(head)
        socket.pipe(target).pipe(socket)
      })
    } catch {
      socket.destroy()
    }
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  return proxy
}

const input = z.object({
  url: z
    .string()
    .max(2048)
    .refine((url) => /^https:\/\//.test(url) && !!detect(url)),
  width: z.number().int().min(1).max(3840),
  height: z.number().int().min(1).max(2160),
  id: z.string().max(80),
  wid: z.string().optional(),
  token: z.string().optional(),
})
async function authorize(req: Request, params: z.infer<typeof input>) {
  if (!params.token && !params.wid) {
    requireThat(!process.env.PUBLIC_ORIGIN && req.socket.remoteAddress === '127.0.0.1')
    return
  }
  await db.transaction(async (tx) => {
    if (params.token) {
      const workspace = await source(tx, params.token)
      const state = await document(tx, workspace.id)
      requireThat(
        !state.hidden &&
          state.published &&
          mediaIn({
            ...state.published,
            layers: state.published.layers.filter((layer) => layer.visible),
          }).some((layer) => layer.id === params.id && layer.visible && layer.source === params.url),
      )
    } else {
      const member = await actor(tx, req, params.wid!)
      if (member.user.role === 'viewer') {
        const state = await document(tx, member.id)
        requireThat(
          state.draft.scenes.some((scene) => mediaIn(scene).some((layer) => layer.source === params.url)),
        )
      }
    }
  })
}

export function browserSources(preparePage?: (page: Page) => Promise<void>) {
  const router = Router()
  let active = 0
  router.post('/browser-source', async (req, res) => {
    const params = input.parse(req.body)
    await authorize(req, params)
    requireThat(active < 6, 429, 'Browser source limit reached')
    active++
    const abort = new AbortController()
    res.on('close', () => abort.abort())
    const proxy = await publicProxy().catch(() => null)
    try {
      const address = proxy?.address()
      if (!address || typeof address === 'string' || res.destroyed) throw Error()
      const browser = await chromium.launch({
        executablePath: process.env.BROWSER_EXECUTABLE,
        channel: process.env.BROWSER_EXECUTABLE ? undefined : process.env.PLAYWRIGHT_CHANNEL || 'chrome',
        // The offline test fixture intercepts every request before navigation.
        chromiumSandbox: !preparePage,
        proxy: { server: 'http://127.0.0.1:' + address.port },
        args: [
          '--proxy-bypass-list=<-loopback>',
          '--disable-quic',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        ],
      })
      const close = () => void browser.close().catch(() => {})
      const startup = setTimeout(close, 30000)
      abort.signal.addEventListener('abort', close)
      try {
        if (res.destroyed) return
        const page = await browser.newPage({
          viewport: { width: params.width, height: params.height },
          acceptDownloads: false,
          serviceWorkers: 'block',
        })
        page.on('popup', (popup) => void popup.close().catch(() => {}))
        await preparePage?.(page)
        await page.goto(params.url, { waitUntil: 'commit', timeout: 20000 })
        clearTimeout(startup)
        res.type('text/plain').set('X-Accel-Buffering', 'no')
        let nextCheck = Date.now() + 10000
        while (!res.destroyed) {
          if (Date.now() >= nextCheck) {
            await authorize(req, params)
            nextCheck = Date.now() + 10000
          }
          const frame = await page.screenshot({ type: 'jpeg', quality: 82, timeout: 10000 })
          if (!res.write(frame.toString('base64') + '\n')) await once(res, 'drain', { signal: abort.signal })
          await delay(100, undefined, { signal: abort.signal })
        }
      } finally {
        clearTimeout(startup)
        abort.signal.removeEventListener('abort', close)
        await browser.close()
      }
    } catch {
      if (!res.headersSent && !res.destroyed) res.status(502)
      res.end()
    } finally {
      proxy?.close()
      active--
    }
  })

  return router
}
