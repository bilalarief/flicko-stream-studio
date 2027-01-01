import { networkInterfaces } from 'node:os'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'

const addresses = Object.values(networkInterfaces())
  .flat()
  .filter(
    (entry) =>
      entry.family === 'IPv4' &&
      !entry.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address),
  )
  .map((entry) => entry.address)
const host = process.env.LAN_IP || (addresses.length === 1 ? addresses[0] : undefined)
if (!host || !addresses.includes(host))
  throw Error('Set LAN_IP to a local network address. Available addresses: ' + addresses.join(', '))
const port = Number(process.env.LAN_PORT || 5180)
const origin = new URL('https://' + host + ':' + port).origin
const dir = resolve('.layercast', port === 5180 ? 'phone-demo' : 'phone-demo-' + port)
mkdirSync(dir, { recursive: true, mode: 0o700 })
const cert = resolve(dir, 'local.crt'),
  key = resolve(dir, 'local.key')
const existing = existsSync(cert) && existsSync(key) && new X509Certificate(readFileSync(cert))
if (!existing || !existing.checkIP(host) || Date.parse(existing.validTo) < Date.now() + 3600000) {
  const bundled = 'C:/Program Files/Git/usr/bin/openssl.exe'
  const openssl = existsSync(bundled) ? bundled : 'openssl'
  execFileSync(openssl, [
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-noenc',
    '-days',
    '7',
    '-sha256',
    '-subj',
    '/CN=' + host,
    '-addext',
    'subjectAltName=IP:' + host,
    '-addext',
    'basicConstraints=critical,CA:FALSE',
    '-addext',
    'extendedKeyUsage=serverAuth',
    '-keyout',
    key,
    '-out',
    cert,
  ])
}
Object.assign(process.env, {
  HOST: host,
  PORT: String(port),
  PUBLIC_ORIGIN: origin,
  TLS_CERT_FILE: cert,
  TLS_KEY_FILE: key,
  DATA_DIR: dir,
  LAYERCAST_PHONE_DEMO: '1',
  OWNER_SETUP_CODE: '',
  S3_BUCKET: '',
})
const outfile = resolve(dir, 'server.mjs')
await build({
  entryPoints: ['server/index.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  packages: 'external',
  format: 'esm',
})
console.log('Self-signed certificate SHA-256', new X509Certificate(readFileSync(cert)).fingerprint256)
await import(pathToFileURL(outfile).href)
