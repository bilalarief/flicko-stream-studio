import 'dotenv/config'
import { readFileSync } from 'node:fs'
import https from 'node:https'
import http from 'node:http'
import { createApp } from './app'
import { db } from './database'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 5173)
const host = dev ? '127.0.0.1' : process.env.HOST || '127.0.0.1'
if (!['127.0.0.1', 'localhost'].includes(host) && !process.env.PUBLIC_ORIGIN)
  throw Error('Set PUBLIC_ORIGIN for remote hosting')
const { app, dispose } = await createApp(dev)
const { TLS_CERT_FILE: cert, TLS_KEY_FILE: key } = process.env
if ((cert || key) && (!cert || !key || !process.env.PUBLIC_ORIGIN || dev))
  throw Error('Direct HTTPS requires both TLS files, PUBLIC_ORIGIN and a production build')
const server =
  cert && key
    ? https.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, app)
    : http.createServer(app)
const phoneDemo = process.env.LAYERCAST_PHONE_DEMO === '1'
if (phoneDemo) {
  let reached = false
  let opened = false
  server.on('connection', (socket) => {
    if (reached || socket.remoteAddress === host) return
    reached = true
    console.log('A second device reached this PC. Waiting for HTTPS.')
  })
  server.on('request', (req) => {
    if (opened || req.socket.remoteAddress === host) return
    opened = true
    console.log('A second device completed HTTPS and requested a page.')
  })
}
server.listen(port, host, () => {
  const url = process.env.PUBLIC_ORIGIN || 'http://' + host + ':' + port
  console.log('Flicko ready at ' + url + (phoneDemo ? '/demo' : ''))
  if (phoneDemo) console.log('Keep this window open. Press Ctrl+C to stop. Waiting for another device…')
})
let closing = false
async function close() {
  if (closing) return
  closing = true
  server.close()
  server.closeAllConnections()
  await dispose()
  await db.close()
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
