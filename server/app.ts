import { browserSources } from './browserSources'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { accounts } from './accounts'
import { assets, cleanup } from './assets'
import { broadcast } from './broadcast'
import { data } from './database'
import { resolve } from 'node:path'

export async function createApp(
  dev = false,
  test = false,
  preparePage?: Parameters<typeof browserSources>[0],
) {
  const app = express()
  app.disable('x-powered-by')
  const origin = process.env.PUBLIC_ORIGIN
  if (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))
    throw Error('PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash')
  if (origin && !process.env.TLS_KEY_FILE) app.set('trust proxy', 1)
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    })
    if (origin) res.set('Strict-Transport-Security', 'max-age=31536000')
    if (!dev)
      res.set(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https:; font-src 'self' data:; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; frame-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      )
    if (req.path === '/minimap-map.html') {
      res.set('X-Frame-Options', 'SAMEORIGIN')
      res.set(
        'Content-Security-Policy',
        "sandbox allow-scripts allow-same-origin; default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js; worker-src blob:; style-src 'unsafe-inline' https://cdn.jsdelivr.net; img-src data: blob: https://tiles.openfreemap.org; connect-src https://tiles.openfreemap.org https://router.project-osrm.org; frame-ancestors 'self'",
      )
    }
    if (req.path.startsWith('/api/')) {
      if (origin && !req.secure) {
        res.status(400).json({ error: 'HTTPS required' })
        return
      }
      res.set('Cache-Control', 'private,no-store')
      const expected = origin || 'http://' + req.headers.host
      if (
        (!origin && !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) ||
        (req.headers.origin && req.headers.origin !== expected) ||
        (!['GET', 'HEAD'].includes(req.method) && req.headers['x-layercast'] !== '1')
      ) {
        res.status(403).json({ error: 'Use localhost or the configured HTTPS origin' })
        return
      }
    }
    next()
  })
  app.use(
    '/api',
    express.json({ limit: '3mb' }),
    accounts,
    assets,
    browserSources(test ? preparePage : undefined),
    broadcast,
    (_req, res) => {
      res.status(404).json({ error: 'Unknown endpoint' })
    },
  )
  const error: ErrorRequestHandler = (err, req, res, _next) => {
    if (res.headersSent) {
      res.end()
      return
    }
    const status = err instanceof ZodError ? 400 : err.status || 500
    if (status === 404 && /^\/api\/output\/[^/]+$/.test(req.path)) {
      res.type('text/event-stream').end('event: revoked\ndata: true\n\n')
      return
    }
    if (status >= 500) console.error(err.name, err.code || 'server error')
    res.status(status).json({
      error:
        status >= 500
          ? 'Server error. Check storage and server configuration.'
          : err instanceof ZodError
            ? 'Invalid input. Check the fields and try again.'
            : err.message,
    })
  }
  app.use(error)
  await cleanup()
  const timer = setInterval(() => cleanup().catch(() => console.error('Cleanup will retry')), 60000)
  timer.unref()
  if (dev) {
    const { createServer } = await import('vite')
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: test ? null : { ignored: [data + '/**'] },
        fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.layercast/**', data + '/**'] },
      },
    })
    app.use(vite.middlewares)
    return {
      app,
      dispose: async () => {
        clearInterval(timer)
        await vite.close()
      },
    }
  }
  app.use(express.static(resolve('dist'), { index: false }))
  app.get(/.*/, (_req, res) => res.sendFile(resolve('dist/index.html')))
  return {
    app,
    dispose: async () => {
      clearInterval(timer)
    },
  }
}
