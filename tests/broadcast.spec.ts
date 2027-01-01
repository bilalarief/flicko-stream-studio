import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { detect } from '../src/mediaSchema'
import { basic, makeText, projectSchema } from '../src/model'
import type { Snapshot } from '../src/protocol'
const headers = { 'x-layercast': '1' }
async function post(ctx: APIRequestContext, path: string, data: object = {}) {
  return ctx.post('/api' + path, { headers, data })
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function state(ctx: APIRequestContext, path: string): Promise<Snapshot> {
  const response = await ctx.get('/api' + path)
  expect(response.status()).toBe(200)
  return response.json()
}
async function demo(p: Page) {
  await p.goto('/demo')
  await expect(button(p, 'Go live')).toBeVisible({ timeout: 15000 })
  const path = '/w/' + p.url().split('/').at(-1)
  const s = await state(p.request, path)
  return { path, s }
}
async function goLive(p: Page) {
  await button(p, 'Go live').click()
  const dialog = p.getByRole('dialog', { name: 'Go live confirmation' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Go live', exact: true }).click()
}
test('output scope, draft isolation, live editing, reconnect, emergency latch and rotation', async ({
  page: p,
  browser,
}) => {
  const { s, path } = await demo(p)
  const output = await browser.newPage()
  await output.goto('/overlay/' + s.token)
  await expect(output.locator('body')).toContainText('STARTING')
  await expect(output.locator('button,input,aside,.grid')).toHaveCount(0)
  await button(p, 'Starting').click()
  await p.getByLabel('Text content').fill('QUEUE')
  await expect.poll(async () => (await state(p.request, path)).version).toBeGreaterThan(1)
  await expect(output.locator('body')).not.toContainText('QUEUE')
  await goLive(p)
  await expect(output.locator('body')).toContainText('QUEUE')
  await p.getByLabel('Text content').fill('ON AIR')
  await expect(output.locator('body')).toContainText('ON AIR')
  await output.reload()
  await expect(output.locator('body')).toContainText('ON AIR')
  await output.context().setOffline(true)
  await p.getByLabel('Text content').fill('BACK ONLINE')
  await expect
    .poll(async () => JSON.stringify((await state(p.request, path)).published))
    .toContain('BACK ONLINE')
  await output.context().setOffline(false)
  await expect(output.locator('body')).toContainText('BACK ONLINE', { timeout: 12000 })
  await button(p, 'Hide all').click()
  await expect(output.locator('body')).toBeEmpty()
  await goLive(p)
  await expect(output.locator('body')).not.toContainText('BACK ONLINE')
  await button(p, 'Restore output').click()
  await expect(output.locator('body')).toContainText('BACK ONLINE')
  await button(p, 'Workspace settings').click()
  p.once('dialog', (d) => d.accept())
  await button(p, 'Regenerate URL').click()
  await expect(output.locator('body')).toBeEmpty()
  await output.reload()
  await expect(output.locator('body')).not.toContainText('BACK ONLINE')
  expect((await state(p.request, path)).token).not.toEqual(s.token)
  await output.close()
})
test('private uploads, output visibility scope, range requests and synchronized playback', async ({
  page: p,
  browser,
}) => {
  const { s, path } = await demo(p)
  const other = await browser.newPage()
  const foreign = await demo(other)
  const file = await readFile('public/sample.png')
  const put = await p.request.post('/api' + path + '/assets?name=sample.png', {
    headers: { ...headers, 'content-type': 'image/png' },
    data: file,
  })
  expect(put.status()).toBe(200)
  const { source } = await put.json()
  const suffix = '/assets/' + source.split(':')[1]
  expect((await other.request.get('/api' + path + suffix)).status()).toBe(401)
  expect((await other.request.get('/api' + foreign.path + suffix)).status()).toBe(404)
  expect((await p.request.get('/api/output/' + s.token + suffix)).status()).toBe(403)
  const bad = await p.request.post('/api' + path + '/assets?name=bad.png', {
    headers: { ...headers, 'content-type': 'image/png' },
    data: Buffer.from('invalid file content'),
  })
  expect(bad.status()).toBe(415)
  await button(p, 'New scene').click()
  await button(p, 'Add overlay').click()
  await expect(p.getByRole('button', { name: /Live Translate|Minimap HUD/i })).toHaveCount(0)
  await button(p, 'Image or video').click()
  await p.getByLabel('Choose media').setInputFiles('public/sample.webm')
  await expect(button(p, 'Play')).toBeVisible()
  await button(p, 'Loop').click()
  await button(p, 'Play').click()
  await button(p, 'Publish').click()
  await expect.poll(async () => (await state(p.request, path)).published?.name).toBe('Scene 5')
  const output = await browser.newPage()
  await output.goto('/overlay/' + s.token)
  const video = output.locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0.1)
  const url = await video.getAttribute('src')
  expect((await p.request.get(url!, { headers: { Range: 'bytes=0-15' } })).status()).toBe(206)
  await button(p, 'Pause').click()
  await button(p, 'Publish').click()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true)
  await expect(p.getByText(/Output · Loaded/)).toBeVisible()
  await button(p, 'Replace').click()
  await p.getByLabel('Choose media').setInputFiles('public/sample.png')
  await expect(p.locator('.board img')).toBeVisible()
  await button(p, 'Publish').click()
  await expect(output.locator('img')).toBeVisible()
  await other.close()
  await output.close()
})
test('owner setup, one-use invites, viewer restrictions, moderator grants, conflicts and revocation', async ({
  page: p,
  browser,
}) => {
  await p.goto('/account')
  await p.getByLabel('Username').fill('owner')
  await p.getByLabel('Password').fill('test-only-passphrase')
  await button(p, 'Create account').click()
  await expect(button(p, 'Go live')).toBeVisible({ timeout: 15000 })
  const path = '/w/' + p.url().split('/').at(-1)
  const s = await state(p.request, path)
  const manage = (data: object) => post(p.request, path + '/manage', data)
  const { key } = await (
    await manage({ action: 'invite', role: 'viewer', publish: true, upload: true })
  ).json()
  const viewer = await browser.newPage()
  const credentials = { name: 'viewer', password: 'another-test-only-passphrase', invite: key }
  expect((await post(viewer.request, '/register', credentials)).status()).toBe(200)
  expect((await post(viewer.request, '/register', { ...credentials, name: 'third' })).status()).toBe(400)
  const v = await state(viewer.request, path)
  expect(v.token).toBeUndefined()
  expect(v.user.publish).toBe(false)
  const write = (mode: string) =>
    post(viewer.request, path + '/state', { mode, client: 'tests', version: s.version, project: s.draft })
  expect((await write('draft')).status()).toBe(403)
  expect((await write('hide')).status()).toBe(403)
  expect(
    (
      await manage({ action: 'permissions', id: v.user.id, role: 'moderator', publish: false, upload: true })
    ).status(),
  ).toBe(200)
  expect((await write('publish')).status()).toBe(403)
  expect((await write('draft')).status()).toBe(200)
  expect((await write('draft')).status()).toBe(409)
  await viewer.goto(p.url())
  await expect(button(viewer, 'Hide all')).toBeVisible()
  await manage({ action: 'remove', id: v.user.id })
  await expect(viewer.getByText(/Access changed/)).toBeVisible()
  expect((await viewer.request.get('/api' + path)).status()).toBe(403)
  await viewer.close()
})
test('QR pairing gives the phone scoped controls and cannot be replayed', async ({ page: p, browser }) => {
  const { s, path } = await demo(p)
  await button(p, 'Workspace settings').click()
  await button(p, 'Pair phone').click()
  const link = await p.getByLabel('Share link').inputValue()
  await expect(p.locator('.pair-link svg')).toBeVisible()
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await phone.goto(link)
  await expect(button(phone, 'Go live')).toBeVisible()
  await expect(phone.getByText(/Live Translate|Minimap HUD|Phone tracker/i)).toHaveCount(0)
  for (const endpoint of ['/map', '/caption'])
    expect((await post(p.request, path + endpoint)).status()).toBe(404)
  expect((await state(phone.request, path)).token).toBeUndefined()
  expect((await post(phone.request, '/pair', { key: link.split('#')[1] })).status()).toBe(400)
  await phone.getByLabel('Scene', { exact: true }).selectOption({ label: 'Media' })
  await goLive(phone)
  await expect.poll(async () => (await state(p.request, path)).published?.name).toBe('Media')
  expect((await state(p.request, path)).token).toBe(s.token)
  await phone.close()
})
test.describe('mobile editing', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('edit a shared text layer and return to the controller', async ({ page: p }) => {
    await demo(p)
    await button(p, 'Multiview').tap()
    const previews = p.getByRole('dialog', { name: 'Scene previews' })
    await previews.getByRole('button', { name: /Main Stream/ }).tap()
    await expect(p.getByLabel('Scene', { exact: true }).locator('option:checked')).toHaveText('Main Stream')
    await button(p, 'Multiview').tap()
    await expect(previews.locator('[aria-current=true]')).toContainText('Main Stream')
    await expect(previews.locator('article:has(.published)')).toContainText('Starting Soon')
    await button(p, 'Close previews').tap()
    await button(p, 'Edit canvas').tap()
    await button(p, 'Scenes').tap()
    await button(p, 'New scene').tap()
    await button(p, 'Add text (T)').tap()
    await button(p, 'Properties').tap()
    const content = p.getByLabel('Text content')
    await content.fill('Edited by phone')
    await button(p, 'Layers').tap()
    await p.locator('.layer-row .row-name').first().tap()
    await button(p, 'Canvas').tap()
    await expect(p.locator('.board')).toContainText('Edited by phone')
    const layer = p.locator('.board [data-layer]').first()
    const box = (await layer.boundingBox())!
    const touch = await p.context().newCDPSession(p)
    const point = { x: box.x + box.width / 3, y: box.y + box.height / 2 }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...point, x: point.x + 40 }],
    })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => (await layer.boundingBox())!.x).toBeGreaterThan(box.x + 20)
    await p.setViewportSize({ width: 844, height: 390 })
    await button(p, 'Properties').tap()
    await expect(content).toHaveValue('Edited by phone')
    await expect(p.locator('.zoom')).toBeInViewport()
    await button(p, 'Controller').tap()
    await expect(p.locator('.monitor')).toContainText('Edited by phone')
  })
})

test('older projects retain ordinary layers and omit retired layers and newly empty groups', () => {
  const text = makeText('Keep this title')
  const map = { type: 'minimap', tasks: [] }
  const caption = { ...makeText('Translating...'), liveCaption: true }
  const group = { ...basic('Mixed'), type: 'group', children: [map, text] }
  const empty = { ...basic('Retired'), type: 'group', children: [caption] }
  const scene = { id: 'scene', name: 'Old scene', layers: [caption, group, map, empty] }
  const project = { version: 1, name: 'Old project', active: scene.id, scenes: [scene] }
  expect(projectSchema.parse(project).scenes[0].layers).toEqual([{ ...group, children: [text] }])
  expect(
    projectSchema.safeParse({ ...project, scenes: [{ ...scene, layers: [{ type: 'unknown' }] }] }).success,
  ).toBe(false)
})

test('canonical link adapters reject unsupported and unsafe inputs', () => {
  for (const [url, provider] of [
    ['https://youtu.be/M7lc1UVf-VE', 'youtube'],
    ['https://www.youtube.com/shorts/M7lc1UVf-VE', 'youtube'],
    ['https://www.tiktok.com/@example/video/6718335390845095173', 'tiktok'],
    ['https://instagram.com/reel/abc123/', 'instagram'],
    ['https://instagram.com/p/abc123/', 'instagram'],
    ['https://x.com/user/status/12345678/video/1', 'x'],
    ['https://twitter.com/user/status/12345678', 'x'],
    ['https://example.com/video.mp4?v=1', 'video'],
    ['https://example.com/photo.webp', 'image'],
    ['https://example.com/widget', 'browser'],
    ['https://youtube.com/@channel', 'browser'],
  ])
    expect(detect(url)?.provider).toBe(provider)
  for (const url of [
    'javascript:alert(1)',
    'https://127.0.0.1/a.png',
    'http://site.com/a.mp4',
    'https://localhost/widget',
  ])
    expect(detect(url)).toBeNull()
})

test('dither reveals only the triggered layer and replays in OBS', async ({ page: p, browser }) => {
  const { s } = await demo(p)
  const output = await browser.newPage()
  await output.goto('/overlay/' + s.token)
  await expect(output.locator('body')).toContainText('STARTING')
  await expect(button(p, 'Publish')).toHaveCount(0)
  await button(p, 'Starting').click()
  await p.getByRole('tab', { name: 'Animation' }).click()
  await p.getByLabel('Animation preset').selectOption('dither')
  await p.getByLabel('Animation duration').fill('1800')
  await goLive(p)
  const wave = output.locator('.dither-wave')
  await expect(wave).toHaveCount(1)
  await expect
    .poll(() => wave.evaluate((el) => (el.previousElementSibling as HTMLElement).style.clipPath))
    .toContain('path(')
  await expect(wave).toHaveCount(0)
  await expect(output.locator('body')).toContainText('STARTING')
  await button(p, 'Main Stream').click()
  await button(p, 'Starting Soon').click()
  await expect(p.locator('.board .dither-wave')).toHaveCount(1)
  await expect(wave).toHaveCount(1)
  await expect(wave).toHaveCount(0)
  await button(p, 'Starting').click()
  await p.getByRole('tab', { name: 'Animation' }).click()
  await p.getByLabel('Animation preset').selectOption('fade')
  await p.getByLabel('Animation duration').fill('800')
  await button(p, 'Replay Starting').click()
  const fade = output.locator('[data-reveal="fade"]')
  await expect(fade).toHaveCount(1)
  await expect(fade).toHaveCount(0)
  await p.getByLabel('Animation preset').selectOption('none')
  await expect(wave).toHaveCount(0)
  await output.close()
})
