import { test, expect } from '@playwright/test'

test('an .html file still shows as code in the viewer', async ({ page }) => {
  await page.goto('/view/code/page.html')
  await expect(page.getByText('<h1>Hello page</h1>')).toBeVisible()
  // The file's own script must not have run in the app page.
  await expect(page).not.toHaveTitle('ran')
})

test('/raw/ sends HTML as a sandboxed attachment', async ({ request }) => {
  const res = await request.get('/raw/code/page.html')
  expect(res.status()).toBe(200)
  const h = res.headers()
  expect(h['content-type']).toContain('text/html')
  expect(h['content-disposition']).toBe("attachment; filename*=UTF-8''page.html")
  expect(h['content-security-policy']).toBe('sandbox')
  expect(h['x-content-type-options']).toBe('nosniff')
})

test('/raw/ images stay inline but sandboxed', async ({ request }) => {
  const res = await request.get('/raw/images/logo.png')
  expect(res.status()).toBe(200)
  const h = res.headers()
  expect(h['content-type']).toContain('image/png')
  expect(h['content-disposition']).toBeUndefined()
  expect(h['content-security-policy']).toBe('sandbox')
})

test('/raw/ sends SVG as an attachment', async ({ request }) => {
  const res = await request.get('/raw/images/diagram.svg')
  expect(res.headers()['content-disposition']).toBe("attachment; filename*=UTF-8''diagram.svg")
})

test('/raw/ errors carry the hardening headers', async ({ request }) => {
  const res = await request.get('/raw/nope.txt')
  expect(res.status()).toBe(404)
  expect(res.headers()['content-security-policy']).toBe('sandbox')
  expect(res.headers()['x-content-type-options']).toBe('nosniff')
})
