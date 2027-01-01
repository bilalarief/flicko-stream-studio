import { drivingDetector, cameraTarget } from '../src/minimapMotion'
import { makeMinimap } from '../src/model'
import { visibleRoute, demoRoute } from '../src/minimapRoute'
import { test, expect, type Page, type Locator } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const layers = (p: Page) => p.locator('.layer-row .row-name')
const surface = (p: Page) => p.locator('.board [data-layer]')
async function drag(p: Page, loc: Locator, x: number, y: number) {
  const box = (await loc.boundingBox())!
  const [a, b] = [box.x + box.width / 2, box.y + box.height / 2]
  await p.mouse.move(a, b)
  await p.mouse.down()
  await p.mouse.move(a + x, b + y, { steps: 6 })
}
async function move(p: Page, loc: Locator, x: number, y: number) {
  await drag(p, loc, x, y)
  await p.mouse.up()
}
async function fill(p: Page, name: string, v: string) {
  await field(p, name).fill(v)
  await field(p, name).blur()
}
async function add(p: Page, kind: string) {
  await button(p, 'Add overlay').click()
  await button(p, kind).last().click()
}
test.beforeEach(async ({ page: p }) => {
  await p.goto('/local')
  await expect(button(p, 'Add overlay')).toBeVisible()
})

test('objectives keep tasks and progress across styles and automatically focus', async ({ page: p }) => {
  await add(p, 'Objectives')
  const hud = p.locator('.board .objective-hud')
  const visible = hud.locator('.obj-row[aria-hidden="false"] .obj-label')
  await expect(hud).toHaveAttribute('data-preset', 'Pita')
  await fill(p, 'Objective 2', 'Visit the market')
  await field(p, 'New objective').fill('Photograph the sunset')
  await button(p, 'Add objective').click()
  await button(p, 'Activate objective 5').click()
  for (const preset of ['Pasar', 'Tenun', 'Pita']) {
    await button(p, preset).click()
    await expect(hud).toHaveAttribute('data-preset', preset)
    await expect(hud.locator('.obj-full .obj-count')).toHaveText('1/5')
  }
  await fill(p, 'Auto focus delay', '1')
  await expect(visible).toHaveText(['Photograph the sunset'])
  await expect(hud.locator('.obj-full')).toHaveCSS('pointer-events', 'none')
  await expect(hud.locator('.obj-small')).toHaveCSS('pointer-events', 'auto')
  await button(p, 'Show list').click()
  await expect(visible).toHaveCount(5)
  await button(p, 'Complete active').click()
  await expect(visible).toHaveText(['Visit the market'])
  await button(p, 'Remove objective 5').click()
  await expect(hud.locator('.obj-full .obj-count')).toHaveText('1/4')
  await p.reload()
  await expect(visible).toHaveText(['Visit the market'])
})

test('Tenun keeps each progress segment aligned with its objective in both states', async ({ page: p }) => {
  await add(p, 'Objectives')
  await button(p, 'Tenun').click()
  await fill(p, 'Auto focus delay', '1')
  await button(p, 'Complete objective 4').click()
  const hud = p.locator('.board .objective-hud')
  for (const panel of ['.obj-full', '.obj-small']) {
    const segments = hud.locator(panel + ' .obj-progress > span')
    await expect(segments).toHaveCount(4)
    await expect(segments.first()).toHaveCSS('height', panel === '.obj-full' ? '5px' : '4px')
    await expect(segments.first()).toHaveCSS('margin', '0px')
    await expect(segments.nth(1)).toHaveCSS('background-color', 'rgb(48, 116, 97)')
    await expect(segments.last()).toHaveCSS('background-color', 'rgb(218, 254, 104)')
  }
  await expect(hud).toHaveAttribute('data-state', 'focused')
  const width = await hud.locator('.obj-row[data-current=true]').evaluate((el) => el.clientWidth)
  await expect(hud.locator('.obj-small .obj-progress')).toHaveCSS('width', width + 'px')
  await button(p, 'Reopen objective 4').click()
  await expect(hud.locator('.obj-full .obj-progress [data-done=true]')).toHaveCount(1)
})

test('objectives show completion in the stream preview and can restart', async ({ page: p }) => {
  await add(p, 'Objectives')
  await button(p, 'Tenun').click()
  await fill(p, 'Auto focus delay', '1')
  for (let i = 0; i < 3; i++) await button(p, 'Complete active').click()
  const popup = p.waitForEvent('popup')
  await button(p, 'Preview').click()
  const preview = await popup
  const finish = preview.locator('.obj-finish')
  await expect(finish).toHaveAttribute('data-phase', /^(enter|cuts)$/)
  await expect(finish).toHaveAttribute('data-phase', 'cuts', { timeout: 3000 })
  await expect(finish.locator('canvas')).toHaveAttribute('data-cut', /^[1-4]$/)
  await expect(finish).toHaveAttribute('data-phase', 'en', { timeout: 6000 })
  await expect(finish).toHaveAttribute('aria-label', 'All objectives complete!')
  await expect(finish.locator('.obj-score')).toHaveText('4 / 4')
  await expect(finish).toHaveAttribute('data-phase', 'id', { timeout: 7000 })
  await expect(finish).toHaveAttribute('aria-label', 'Semua objektif selesai!')
  await preview.close()
  await button(p, 'Replay completion').click()
  await expect(p.locator('.board .obj-finish')).toHaveAttribute('data-phase', /^(enter|cuts)$/)
  await button(p, 'Restart list').click()
  await expect(p.locator('.board .obj-full .obj-count')).toHaveText('0/4')
  await expect(p.locator('.board .obj-row[data-current="true"]')).toContainText('Visit Braga')
})

test('canvas zoom keeps the zoom controls fixed', async ({ page: p }) => {
  const controls = p.locator('.zoom')
  const initial = await controls.boundingBox()
  await p.getByTitle('Actual size').click()
  await expect(p.locator('.board')).toHaveCSS('width', '1920px')
  expect(await controls.boundingBox()).toEqual(initial)
  await button(p, 'Zoom in').click()
  await expect(controls).toContainText('110%')
  expect(await controls.boundingBox()).toEqual(initial)
  const canceled = await p
    .locator('.stage')
    .evaluate(
      (stage) =>
        !stage.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, cancelable: true })),
    )
  expect(canceled).toBe(true)
  await expect(controls).toContainText('115%')
  expect(await controls.boundingBox()).toEqual(initial)
})

test('shape and text properties, keyboard editing, order and lock', async ({ page: p }) => {
  await button(p, 'New scene').click()
  await add(p, 'Rectangle')
  await fill(p, 'Fill HEX', '11AACC')
  await fill(p, 'Opacity', '62')
  await expect(surface(p).locator('g')).toHaveAttribute('fill', '#11AACC')
  await expect(surface(p)).toHaveCSS('opacity', '0.62')
  await button(p, 'Lock aspect ratio').click()
  await fill(p, 'Width', '800')
  await expect(field(p, 'Height')).toHaveValue('400')
  await add(p, 'Text')
  await field(p, 'Text content').fill('Line 1\nLine 2')
  expect(Number(await field(p, 'Height').inputValue())).toBeGreaterThan(210)
  await p.keyboard.press('ArrowLeft')
  await p.keyboard.press('Delete')
  await expect(field(p, 'Text content')).toHaveValue('Line 1\nLine ')
  await fill(p, 'Font size', '48')
  await fill(p, 'Text color HEX', '#FFCC00')
  await button(p, 'Italic').click()
  await expect(surface(p).last()).toHaveText('Line 1\nLine ')
  await expect(surface(p).last().locator('div > div').last()).toHaveCSS('font-size', '48px')
  await expect(layers(p)).toHaveText(['Text', 'Rectangle'])
  await layers(p).first().click({ button: 'right' })
  await button(p, 'Move down').click()
  await expect(layers(p)).toHaveText(['Rectangle', 'Text'])
  await expect(surface(p).last().locator('svg')).toHaveCount(1)
  await button(p, 'Hide Rectangle').click()
  await expect(surface(p)).toHaveCount(1)
  await button(p, 'Show Rectangle').click()
  await button(p, 'Rectangle').click()
  await button(p, 'Lock Rectangle').click()
  await p.keyboard.press('Delete')
  await expect(layers(p)).toHaveCount(2)
  await button(p, 'Unlock Rectangle').click()
  await p.keyboard.press('Control+d')
  await expect(layers(p)).toHaveCount(3)
  await p.keyboard.press('Delete')
  await expect(layers(p)).toHaveCount(2)
  await p.keyboard.press('Control+z')
  await expect(layers(p)).toHaveCount(3)
  await p.keyboard.press('Control+Shift+z')
  await expect(layers(p)).toHaveCount(2)
})

test('pointer transforms are atomic and operate on either layer type', async ({ page: p }) => {
  await button(p, 'New scene').click()
  for (const kind of ['Rectangle', 'Text']) {
    await add(p, kind)
    const x = field(p, 'X position'),
      before = await x.inputValue()
    const stored = () => p.evaluate(() => localStorage.getItem('layercast:draft:1'))
    const initial = await stored()
    await drag(p, surface(p).last(), -80, -40)
    expect(await stored()).toBe(initial)
    await p.mouse.up()
    expect(await stored()).not.toBe(initial)
    expect(Number(await x.inputValue())).toBeLessThan(Number(before))
    await p.keyboard.press('Control+z')
    await expect(x).toHaveValue(before)
    const width = Number(await field(p, 'Width').inputValue())
    await move(p, p.locator('[data-handle=se]'), 35, 22)
    expect(Number(await field(p, 'Width').inputValue())).toBeGreaterThan(width)
    await move(p, p.locator('[data-handle=corner-rotate]').nth(1), 46, 18)
    expect(Number(await field(p, 'Rotation').inputValue())).toBeGreaterThan(0)
    const h = await field(p, 'Height').inputValue()
    await move(p, p.locator('[data-handle=e]'), 22, 14)
    await expect(field(p, 'Height')).toHaveValue(h)
  }
})

test('groups move, ungroup, multi-select and paste with distinct ids', async ({ page: p }) => {
  const stripe = surface(p).nth(3)
  const left = await stripe.evaluate((el) => el.getBoundingClientRect().x)
  await move(p, stripe, 50, 30)
  expect(await stripe.evaluate((el) => el.getBoundingClientRect().x)).toBeGreaterThan(left + 35)
  await button(p, 'Ungroup to edit layers').click()
  await expect(layers(p)).toHaveCount(7)
  await button(p, 'Starting').click()
  await button(p, 'Subtitle').click({ modifiers: ['Shift'] })
  await p.keyboard.press('Shift+ArrowRight')
  await expect(p.locator('.selection')).toHaveCount(2)
  await button(p, 'Group layers').click()
  await expect(layers(p)).toHaveCount(6)
  await p.keyboard.press('Control+c')
  await p.keyboard.press('Control+v')
  await expect(layers(p)).toHaveCount(7)
  await p.reload()
  await expect(layers(p)).toHaveCount(7)
})

test('save checkpoint, restore, export and re-import', async ({ page: p }) => {
  await button(p, 'Save').click()
  await button(p, 'New scene').click()
  await p.reload()
  await expect(layers(p)).toHaveCount(0)
  await button(p, 'Project menu').click()
  await button(p, 'Restore saved').click()
  await expect(layers(p)).toHaveCount(5)
  const download = p.waitForEvent('download')
  await button(p, 'Project menu').click()
  await button(p, 'Export JSON').click()
  const path = await (await download).path()
  await button(p, 'New scene').click()
  await p.locator('header input[type=file]').setInputFiles(path)
  await expect(layers(p)).toHaveCount(5)
  await p
    .locator('header input[type=file]')
    .setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(p.getByRole('status')).toContainText('Invalid')
  await expect(layers(p)).toHaveCount(5)
})

test('preview is a transparent snapshot, with no editor controls or hidden layers', async ({ page: p }) => {
  await button(p, 'Grid').click()
  await button(p, 'Safe areas').click()
  await button(p, 'Hide Soon').click()
  await field(p, 'Text content').fill('<b>Hello</b>')
  const popup = p.waitForEvent('popup')
  await button(p, 'Preview').click()
  const preview = await popup
  await expect(preview.locator('body')).toContainText('<b>Hello</b>')
  await expect(preview.locator('body')).not.toContainText('SOON')
  await expect(preview.locator('body')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(preview.locator('button,b,input,.selection,.grid,.safe,[data-layer]')).toHaveCount(0)
  await button(p, 'Hide Starting').click()
  await preview.reload()
  await expect(preview.locator('body')).toContainText('<b>Hello</b>')
})

test('drag ordering, scene actions and anchor-based scaling', async ({ page: p }) => {
  const rows = p.locator('.layer-row')
  await rows.first().dragTo(rows.nth(2), { targetPosition: { x: 56, y: 37 } })
  await expect(layers(p).nth(2)).toHaveText('Starting')
  await button(p, 'Starting Soon options').click()
  await button(p, 'Duplicate scene').click()
  await expect(p.locator('.caption')).toContainText('Starting Soon copy')
  await button(p, 'Starting Soon copy options').click()
  await button(p, 'Delete scene').click()
  await button(p, 'Delete scene').click()
  await expect(p.locator('.scene-row')).toHaveCount(3)
  await button(p, 'New scene').click()
  await button(p, 'Add overlay').click()
  await button(p, 'Add overlay').click()
  await expect(p.getByRole('menu')).toHaveCount(0)
  await p.keyboard.press('r')
  await button(p, 'Scale & anchor').click()
  await button(p, 'Anchor center').click()
  await fill(p, 'Scale', '50')
  await button(p, 'Apply').click()
  await expect(field(p, 'Width')).toHaveValue('300')
  await expect(field(p, 'X position')).toHaveValue('810')
})

test('preview editing, corner controls and drag selection', async ({ page: p }) => {
  await button(p, 'New scene').click()
  await add(p, 'Rectangle')
  await move(p, p.locator('[data-handle=radius-nw]'), 16, 0)
  expect(Number(await field(p, 'Radius').inputValue())).toBeGreaterThan(0)
  await fill(p, 'Radius', '20')
  await expect(surface(p).locator('rect')).toHaveAttribute('rx', '20')
  await move(p, p.locator('[data-handle=corner-rotate]').first(), 0, 20)
  expect(Number(await field(p, 'Rotation').inputValue())).not.toBe(0)
  await add(p, 'Text')
  await surface(p).last().dblclick()
  const inline = field(p, 'Edit preview text')
  await expect(inline).toHaveCSS('overflow', 'hidden')
  await inline.fill('First line\nSecond line')
  await expect(field(p, 'Text content')).toHaveValue('First line\nSecond line')
  await inline.press('Escape')
  await expect(inline).toHaveCount(0)
  const board = (await p.locator('.board').boundingBox())!
  await p.mouse.move(board.x + 2, board.y + 2)
  await p.mouse.down()
  await p.mouse.move(board.x + board.width - 2, board.y + board.height - 2, { steps: 5 })
  await p.mouse.up()
  await expect(p.locator('.selection')).toHaveCount(2)
})

test('text tracks the longest line and box resizing switches to wrapping', async ({ page: p }) => {
  await button(p, 'New scene').click()
  await add(p, 'Text')
  await surface(p).dblclick()
  const editor = field(p, 'Edit preview text')
  const width = async () => Number(await field(p, 'Width').inputValue())
  const initial = await width()
  await editor.fill('A much longer line of text in the preview')
  const wide = await width()
  expect(wide).toBeGreaterThan(initial)
  await editor.fill('A much longer line of text in the preview\nShort')
  expect(await width()).toBe(wide)
  await editor.fill('Short')
  expect(await width()).toBeLessThan(initial)
  await editor.press('Escape')
  await move(p, p.locator('[data-handle=e]'), 40, 0)
  const fixed = await width()
  await field(p, 'Text content').fill('A much longer line of text in the sidebar')
  expect(await width()).toBe(fixed)
  expect(Number(await field(p, 'Height').inputValue())).toBeGreaterThan(200)
})

test('scale multiple layers around the opposite corner and undo', async ({ page: p }) => {
  await button(p, 'New scene').click()
  await add(p, 'Rectangle')
  await add(p, 'Text')
  await button(p, 'Rectangle').click({ modifiers: ['Shift'] })
  const frame = p.locator('.shared-frame')
  const before = (await frame.boundingBox())!
  await move(p, p.locator('[data-handle=scale-se]'), 55, 20)
  const after = (await frame.boundingBox())!
  expect(after.width).toBeGreaterThan(before.width + 40)
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.y).toBeCloseTo(before.y, 0)
  await p.keyboard.press('Control+z')
  expect((await frame.boundingBox())!.width).toBeCloseTo(before.width, 0)
})

test('typing beyond the preview keeps other overlays stationary', async ({ page: p }) => {
  await button(p, 'New scene').click()
  await add(p, 'Rectangle')
  await add(p, 'Text')
  const rectangle = surface(p).first()
  const before = await rectangle.boundingBox()
  await surface(p).last().dblclick()
  const editor = field(p, 'Edit preview text')
  await editor.pressSequentially('Long preview text '.repeat(6))
  await expect.poll(() => rectangle.boundingBox(), { timeout: 1000 }).toEqual(before)
  await editor.press('Escape')
  expect(await rectangle.boundingBox()).toEqual(before)
})

test('Alt-drag crops without resizing and restores the source', async ({ page: p }) => {
  await button(p, 'New scene').click()
  for (const kind of ['Rectangle', 'Text']) {
    await add(p, kind)
    const layer = surface(p).last()
    const original = (await layer.boundingBox())!
    const frame = p.locator('.selection')
    await p.keyboard.down('Alt')
    await move(p, p.locator('[data-handle=nw]'), 32, 12)
    await p.keyboard.up('Alt')
    expect(await layer.boundingBox()).toEqual(original)
    const cropped = (await frame.boundingBox())!
    expect(cropped.width).toBeCloseTo(original.width - 32, 0)
    expect(cropped.height).toBeCloseTo(original.height - 12, 0)
    await expect(layer).toHaveCSS('clip-path', /^inset/)
    await p.keyboard.down('Alt')
    await move(p, p.locator('[data-handle=nw]'), -50, -30)
    await p.keyboard.up('Alt')
    await expect(layer).toHaveCSS('clip-path', 'none')
    await p.keyboard.press('Control+z')
    await expect(layer).toHaveCSS('clip-path', /^inset/)
    await button(p, 'Reset crop').click()
    await expect(layer).toHaveCSS('clip-path', 'none')
  }
  await button(p, 'Rectangle').click({ modifiers: ['Shift'] })
  await button(p, 'Group layers').click()
  await p.keyboard.down('Alt')
  await move(p, p.locator('[data-handle=scale-e]'), -40, 0)
  await p.keyboard.up('Alt')
  await expect(surface(p).first().locator('..')).toHaveCSS('clip-path', /^inset/)
  await p.reload()
  await expect(surface(p).first().locator('..')).toHaveCSS('clip-path', /^inset/)
})

test('canvas shows all scenes as draggable Figma-style frames', async ({ page: p }) => {
  await expect(p.getByRole('button', { name: 'Multiview', exact: true })).toHaveCount(0)
  await expect(p.locator('.stage [data-scene]')).toHaveCount(3)
  await expect(p.locator('.board .caption')).toContainText('Starting Soon')
  await p.getByTitle('Fit all scenes').click()
  const second = p.locator('.scene-frame').first()
  await expect(second).toContainText('Main Stream')
  await second.click({ force: true })
  const actions = p.locator('.scene-actions')
  await expect(actions).toBeVisible()
  await expect(actions.getByRole('button', { name: 'Delete' })).toBeVisible()
  await actions.getByRole('button', { name: 'Make active' }).click()
  await expect(p.locator('.board .caption')).toContainText('Main Stream')
  await add(p, 'Rectangle')
  await p.getByRole('tab', { name: 'Animation' }).click()
  await p.getByLabel('Animation preset').selectOption('fade')
  await p.getByLabel('Animation duration').fill('800')
  await button(p, 'Starting Soon').click()
  await p.getByTitle('Fit all scenes').click()
  await p.locator('.scene-frame', { hasText: 'Main Stream' }).locator('[data-layer]').first().click({ force: true })
  await expect(p.locator('.board .caption')).toContainText('Main Stream')
  await expect(p.locator('.board .selection')).toHaveCount(1)
  await expect(p.locator('.board [data-reveal="fade"]')).toHaveCount(1)
  await expect(p.locator('.board [data-reveal="fade"]')).toHaveCount(0)
  const caption = p.locator('.board .caption')
  const before = (await p.locator('.board').boundingBox())!
  await move(p, caption, 60, 40)
  const after = (await p.locator('.board').boundingBox())!
  expect(after.x).toBeGreaterThan(before.x + 30)
  expect(after.y).toBeGreaterThan(before.y + 20)
  await p.reload()
  await p.getByTitle('Fit all scenes').click()
  await expect(p.locator('.board .caption')).toContainText('Main Stream')
  const reloaded = (await p.locator('.board').boundingBox())!
  expect(reloaded.y).toBeGreaterThan(before.y + 10)
})

test('Minimap HUD renders locally, drives, changes view and survives reload', async ({ page: p }) => {
  const external: string[] = []
  await p.route('https://**/*', (route) => {
    external.push(route.request().url())
    return route.abort()
  })
  await add(p, 'Minimap HUD')
  const hud = p.locator('.board .minimap-hud')
  await expect(button(p, 'Auto')).toHaveAttribute('aria-pressed', 'true')
  await expect(hud).toHaveAttribute('data-mode', '2d')
  await p.getByLabel('Original online map').uncheck()
  external.length = 0
  const lighting = p.getByRole('group', { name: 'Minimap lighting' })
  const clock = lighting.getByRole('button', { name: 'Clock' })
  await expect(clock).toHaveAttribute('aria-pressed', 'true')
  const initialTheme = await hud.getAttribute('data-theme')
  for (const theme of ['day', 'night']) {
    await lighting.getByRole('button', { name: theme }).click()
    await expect(hud).toHaveAttribute('data-theme', theme)
    await expect(hud).toHaveAttribute('data-mode', '2d')
    await expect(hud.locator('.me')).toHaveCSS('width', '40px')
  }
  await clock.click()
  await expect(hud).toHaveAttribute('data-theme', initialTheme!)
  await expect(hud.locator('.dist')).toHaveCount(0)
  await expect(hud.locator('.view')).toHaveCSS('border-radius', '0px')
  await expect(hud.locator('.minimap-route')).toHaveCSS('border-radius', '0px')
  await expect(hud.locator('.view')).toHaveCSS('opacity', '0.8')
  await expect(hud.locator('.view')).toHaveCSS('border-width', '0px')
  await expect(hud.locator('.waypoint')).toHaveCSS('border-width', '0px')
  await expect(hud.locator('.minimap-route polygon')).toHaveCSS('stroke', 'none')
  await expect(hud.locator('.spd')).toHaveCSS('-webkit-text-stroke-width', '0px')
  await expect(hud.locator('.mini .spd')).toHaveText('0 km/h')
  await expect(hud.locator('.mini .speed-frost')).toHaveCSS('backdrop-filter', 'blur(12px)')
  const marker = hud.locator('.waypoint')
  await expect(marker).toHaveCount(1)
  await expect(marker).toHaveCSS('background-color', 'rgb(255, 38, 38)')
  await expect(hud.locator('.dot')).toHaveCount(0)
  const edgeGap = () =>
    hud.evaluate((root) => {
      const box = root.querySelector('.mini')!.getBoundingClientRect()
      const dot = root.querySelector('.waypoint')!.getBoundingClientRect()
      return Math.abs(box.right - dot.left - dot.width / 2)
    })
  await expect.poll(edgeGap).toBeLessThan(0.1)
  const initialPosition = await marker.getAttribute('style')
  const pixels = () => hud.locator('canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL())
  const initial = await pixels()
  expect(initial.length).toBeGreaterThan(10000)
  await button(p, '3D').click()
  await expect(hud).toHaveAttribute('data-mode', '3d')
  await expect.poll(pixels).not.toBe(initial)
  await expect.poll(() => marker.getAttribute('style')).not.toBe(initialPosition)
  await expect.poll(edgeGap).toBeLessThan(0.1)
  await button(p, '2D').click()
  await p.keyboard.down('w')
  await expect(hud.locator('.spd')).toHaveText(/^[2-9]\d km\/h|^1\d\d km\/h/)
  await expect(hud).toHaveAttribute('data-mode', '2d')
  await button(p, 'Auto').click()
  await expect(hud).toHaveAttribute('data-mode', '3d')
  await p.keyboard.up('w')
  await expect(hud.locator('.spd')).toHaveText('0 km/h')
  await expect(hud).toHaveAttribute('data-mode', '2d', { timeout: 6000 })
  await button(p, 'Reset demo route').click()
  await expect(hud.locator('.dist')).toHaveCount(0)
  await expect(hud).toHaveAttribute('data-censored', 'false')
  await button(p, 'Blur location').click()
  await expect(hud).toHaveAttribute('data-censored', 'true')
  await expect(hud.locator('.censor-badge')).toBeVisible()
  await expect(hud.locator('canvas')).toHaveCSS('filter', 'blur(18px)')
  await expect(hud.locator('.minimap-route')).toHaveCSS('opacity', '0')
  await expect(hud.locator('.waypoint')).toHaveCSS('opacity', '0')
  await p.reload()
  await expect(hud).toHaveAttribute('data-mode', '2d')
  await expect(hud).toHaveAttribute('data-censored', 'true')
  await button(p, 'Location blurred').click()
  await expect(hud).toHaveAttribute('data-censored', 'false')
  await expect(hud.locator('.censor-badge')).toHaveCount(0)
  expect(external).toEqual([])
})

test('Minimap HUD animates the original map camera and reverses in flight', async ({ page: p }) => {
  await p.route('https://**/*', (r) =>
    r.request().url().endsWith('maplibre-gl.js')
      ? r.fulfill({
          contentType: 'application/javascript',
          body: `
      window.maplibregl={

        Map:class {
          on(name,fn){if(name==='load')setTimeout(fn,10);if(name==='render')this.render=fn}
          isSourceLoaded(){return true}
          project([lng,lat]){return {lng,lat,x:180+(lng-107.6186)*100000,y:225-(lat+6.9025)*100000}}
          queryRenderedFeatures({lng,lat},{layers}){
            if(layers[0]!=='footprints')throw Error('Wrong hit layer')
            document.body.dataset.coords=lng+','+lat
            return lat< -6.90248 ? [{}]:[]
          }
          getStyle(){return {sources:{tiles:{type:'vector'}},layers:[]}}
          addLayer(){}
          addSource(){} setLayoutProperty(){}
          setPaintProperty(id,key,v){if(key==='fill-extrusion-opacity') document.body.dataset.opacity=v}
          getSource(){return {setData(){}}}
          jumpTo({zoom,pitch}){
            this.render?.()
            document.body.dataset.pitch=pitch
            document.body.dataset.zoom=zoom
            if(pitch>30&&pitch<62)document.body.dataset.tilting='yes'
            if(zoom>18.4&&zoom<18.9)document.body.dataset.zooming='yes'
          }
        }
      }`,
        })
      : r.request().url().includes('router.project-osrm.org')
        ? r.fulfill({
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: {
              routes: [
                {
                  geometry: {
                    coordinates: [
                      [107.6186, -6.903],
                      [107.6186, -6.902],
                      [107.622, -6.902],
                    ],
                  },
                },
              ],
            },
          })
        : r.abort(),
  )
  await add(p, 'Minimap HUD')
  await p.getByLabel('Original online map').check()
  const frame = p.locator('.board iframe[title="Original minimap"]')
  await expect(frame).toHaveClass('loaded')
  const map = frame.contentFrame().locator('body')
  const line = p.locator('.board .minimap-route polygon')
  await expect(line).toHaveAttribute('fill', /^url\(#/)
  await expect(p.locator('.board .minimap-route stop').nth(1)).toHaveAttribute('stop-color', '#00a6ff')
  await expect(p.locator('.board .mini .me path')).toHaveAttribute('fill', '#fff')
  await expect
    .poll(() =>
      line.evaluate((el) => {
        const points = (el as SVGPolygonElement).points
        if (points.length < 4) return null
        const i = points.length / 2
        return [
          Math.round((points[i].x + points[i - 1].x) / 2),
          Math.round((points[i].y + points[i - 1].y) / 2),
        ]
      }),
    )
    .toEqual([360, 175])
  await expect(p.locator('.board .waypoint')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 360, 175)')
  await expect(map).toHaveAttribute('data-coords', '107.6186,-6.9025')
  await expect(map).toHaveAttribute('data-pitch', '62')
  const hud = p.locator('.board .minimap-hud')
  await p.keyboard.down('w')
  await expect(hud.locator('.spd')).toHaveText(/^[2-9]\d km\/h|^1\d\d km\/h/)
  await expect(hud).toHaveAttribute('data-mode', '3d')
  await p.keyboard.up('w')
  await expect(hud).toHaveAttribute('data-mode', '2d', { timeout: 7000 })
  await expect(map).toHaveAttribute('data-pitch', '30')
  await button(p, 'Reset demo route').click()
  await expect(map).toHaveAttribute('data-pitch', '62')
  await p.keyboard.press('e')
  await expect(map).toHaveAttribute('data-zooming', 'yes')
  await p.keyboard.press('q')
  await p.keyboard.press('v')
  await expect(map).toHaveAttribute('data-tilting', 'yes')
  await expect(map).toHaveAttribute('data-pitch', '30')
  await expect(map).toHaveAttribute('data-opacity', /^0(\.00\d+)?$/)
  await p.keyboard.press('v')
  await expect(map).toHaveAttribute('data-pitch', '62')
  await expect(map).toHaveAttribute('data-zoom', '18.4')
})

test('Minimap HUD clips the first exit on rectangular edges without drawing a return leg', () => {
  for (let angle = 0; angle < 360; angle++) {
    const a = (angle * Math.PI) / 180
    const {
      marker: [x, y],
      points,
    } = visibleRoute([
      [180 + 800 * Math.cos(a), 225 + 800 * Math.sin(a)],
      [180, 100],
    ])!
    expect(points).toHaveLength(2)
    expect(points.at(-1)).toEqual([x, y])
    expect(Math.min(x, 360 - x, y, 278 - y)).toBeCloseTo(0, 4)
  }
  const streets = demoRoute()
  for (const y of [0, 29, 31, 55]) expect(streets(0, y, 300, 400)).toContainEqual([0, 60])
  expect(streets(60, 60, 300, 400)).not.toContainEqual([0, 60])
})

test('Minimap HUD keeps the circle at the line endpoint as the destination enters the map', () => {
  for (const x of [420, 361, 360, 359, 317, 224, 180]) {
    const { points, marker } = visibleRoute([
      [180, 80],
      [x, 80],
    ])!
    expect(marker).toEqual(points.at(-1))
    expect(marker[0]).toBeCloseTo(Math.min(x, 360), 5)
    expect(marker[1]).toBe(80)
  }
})

test('Minimap HUD uses driving speed or indoor status with a delay for short stops', () => {
  const detect = drivingDetector()
  expect(detect(4, 0)).toBe(false)
  expect(detect(5, 100)).toBe(true)
  expect(detect(3, 200)).toBe(true)
  expect(detect(0, 300)).toBe(true)
  expect(detect(0, 1799)).toBe(true)
  expect(detect(0, 1800)).toBe(false)
  expect(detect(-6, 1900)).toBe(true)
  const layer = makeMinimap()
  expect(cameraTarget(layer, false, true).pitch).toBe(62)
  expect(cameraTarget(layer, true, false).pitch).toBe(62)
  expect(cameraTarget(layer, false, false).pitch).toBe(30)
  expect(cameraTarget({ ...layer, mode: '2d' }, true, true).pitch).toBe(30)
})

test('Minimap HUD changes palette at 06:00 and 18:00 while idle', async ({ page: p }) => {
  await p.route('https://**/*', (r) => r.abort())
  const at = (hour: number, minute = 0) => p.clock.setFixedTime(new Date(2026, 11, 31, hour, minute))
  await at(5, 59)
  await p.goto('/minimap')
  const hud = p.locator('.minimap-hud')
  await expect(hud).toHaveAttribute('data-theme', 'night')
  const color = () =>
    hud
      .locator('canvas')
      .evaluate((el) =>
        Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(360, 450, 1, 1).data),
      )
  const dark = await color()
  await at(6)
  await expect(hud).toHaveAttribute('data-theme', 'day')
  expect(await color()).not.toEqual(dark)
  await at(17, 59)
  await expect(hud).toHaveAttribute('data-theme', 'day')
  await at(18)
  await expect(hud).toHaveAttribute('data-theme', 'night')
  expect(await color()).toEqual(dark)
})

test('YouTube Live Sub Count supports grouped Calm/Bold styles, presets, sizes and dummy updates', async ({
  page: p,
}) => {
  await add(p, 'YouTube Live Sub Count')
  const hud = p.locator('.sc-hud').first()
  await expect(hud).toBeVisible()
  await expect(hud).toHaveAttribute('data-tone', 'calm')
  await expect(hud).toHaveAttribute('data-preset', 'Pasar')
  await expect(hud).toHaveAttribute('data-size', 'standard')
  await expect(hud.locator('.sc-count .sc-rolling')).toHaveAttribute('aria-label', '38,421,904')
  await expect(hud.locator('.sc-pattern-img')).toBeVisible()

  await button(p, 'Bold').click()
  await expect(hud).toHaveAttribute('data-tone', 'bold')

  await button(p, 'Tenun').click()
  await expect(hud).toHaveAttribute('data-preset', 'Tenun')

  await button(p, 'Compact').click()
  await expect(hud).toHaveAttribute('data-size', 'compact')

  await button(p, 'Test +10 subs').click()
  await expect(hud.locator('.sc-count .sc-rolling')).toHaveAttribute('aria-label', '38,421,914')
})
