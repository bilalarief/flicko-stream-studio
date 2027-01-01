import { test, expect } from '@playwright/test'
test('local assets survive reload and cropping and flipping affect the shared renderer', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New scene' }).click()
  await page.getByRole('button', { name: 'Add overlay' }).click()
  await page.getByRole('button', { name: 'Image or video' }).click()
  await page.getByLabel('Choose media').setInputFiles('public/sample.png')
  await page.getByRole('button', { name: 'Flip horizontal' }).click()
  await page.getByLabel('Crop left').fill('20')
  await page.reload()
  const image = page.locator('.board img')
  await expect(image).toBeVisible()
  await expect(image).toHaveAttribute('src', /^blob:/)
  await expect(image.locator('../../..')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)')
  expect(await image.locator('../..').evaluate((e) => e.getAttribute('style'))).toContain('125%')
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Project menu' }).click()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Import local draft' }).click()
  await expect(page.locator('.board img')).toHaveAttribute('src', /^\/api\/w\//)
  await expect(page.locator('.connection')).toContainText('Demo draft')
  await page.reload()
  await expect(page.locator('.board img')).toBeVisible()
})
test('unsupported links and media errors stay off the broadcast', async ({ page, browser }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Add overlay' }).click()
  await page.getByRole('button', { name: 'Media link' }).click()
  const field = page.getByLabel('Media URL')
  await field.fill('http://example.com/insecure')
  await page.getByRole('button', { name: 'Add link' }).click()
  await expect(page.getByRole('alert')).toContainText('public HTTPS')
  await page.route('https://example.com/missing.png', (route) => route.abort())
  await field.fill('https://example.com/missing.png')
  await page.getByRole('button', { name: 'Add link' }).click()
  await expect(page.getByRole('alert')).toContainText('failed to load')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  const path = '/api/w/' + page.url().split('/').at(-1)
  const token = (await (await page.request.get(path)).json()).token
  const output = await browser.newPage()
  await output.route('https://example.com/missing.png', (route) => route.abort())
  await output.goto('/overlay/' + token)
  await expect(page.getByRole('alert')).toContainText('Output')
  await expect(output.locator('body')).toContainText('STARTING')
  await expect(output.locator('body')).not.toContainText('failed to load')
  await expect(output.locator('img')).toBeHidden()
  await output.close()
})

test('browser sources run a webpage in the editor and published output', async ({ page, context }) => {
  const url = 'https://example.com/widget?theme=dark#score'
  await context.route('https://example.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<body><script>document.body.textContent = "Score " + location.hash</script></body>',
    }),
  )
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Add overlay' }).click()
  await page.getByRole('button', { name: 'Browser or media link' }).click()
  await page.getByLabel('Media URL').fill(url)
  await page.getByLabel('Render full page in Chrome').uncheck()
  await page.getByRole('button', { name: 'Add link' }).click()
  const frame = page.frameLocator('.board iframe').locator('body')
  await expect(frame).toHaveText('Score #score')
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(frame).toHaveText('Score #score')
  const handle = (await page.locator('[data-handle=e]').boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x - 40, handle.y)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const crop = await page
    .locator('.board [data-layer]:has(iframe)')
    .evaluate((el) => getComputedStyle(el).clipPath)
  expect(crop).toMatch(/^inset/)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  const path = '/api/w/' + page.url().split('/').at(-1)
  const token = (await (await page.request.get(path)).json()).token
  const output = await context.newPage()
  await output.goto('/overlay/' + token)
  await expect(output.frameLocator('iframe').locator('body')).toHaveText('Score #score')
  await expect(output.locator('div[style*="clip-path"]:has(iframe)')).toHaveCSS('clip-path', crop)
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await page.getByLabel('Media URL').fill('https://example.com/widget.mp4#override')
  await page.getByLabel('Open as browser source').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Replace' }).click()
  await expect(frame).toHaveText('Score #override')
})

test('full-page mode renders a site that refuses framing in the editor and output', async ({
  page,
  context,
}) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Add overlay' }).click()
  await page.getByRole('button', { name: 'Browser or media link' }).click()
  await page.getByLabel('Media URL').fill('youtube.com')
  await expect(page.getByLabel('Render full page in Chrome')).toBeChecked()
  await page.getByRole('button', { name: 'Add link' }).click()
  const green = (image: HTMLImageElement) => {
    if (!image.naturalWidth) return false
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return r < 10 && g > 240 && b < 10
  }
  await expect.poll(() => page.locator('[data-browser-page]').evaluate(green), { timeout: 20000 }).toBe(true)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  const path = '/api/w/' + page.url().split('/').at(-1)
  const token = (await (await page.request.get(path)).json()).token
  const output = await context.newPage()
  await output.goto('/overlay/' + token)
  await expect
    .poll(() => output.locator('[data-browser-page]').evaluate(green), { timeout: 20000 })
    .toBe(true)
})
