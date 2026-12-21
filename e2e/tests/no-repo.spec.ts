import { test, expect } from '@playwright/test'

test('no branch picker or changes badge appears in non-repo mode', async ({ page }) => {
  await page.goto('/')
  // Wait for the SPA to settle (i.e., /api/git/info to complete).
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.branch-picker')).toHaveCount(0)
  await expect(page.locator('.changes-badge')).toHaveCount(0)
})

test('navigating to /git/commits shows the NoGitRepo placeholder', async ({ page }) => {
  await page.goto('/git/commits')
  await expect(page.getByRole('heading', { name: /Not a git repository/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Back to the file browser/ })).toBeVisible()
})

test('a read-only server shows no Edit button', async ({ page, request }) => {
  const caps = await request.get('/api/capabilities')
  expect(await caps.json()).toEqual({ write: false })
  await page.goto('/view/README.md')
  await expect(page.locator('.file-head')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
})

test('PUT on a read-only server is refused', async ({ request }) => {
  const res = await request.put('/raw/README.md', { headers: { 'If-Match': '*' }, data: 'x' })
  expect(res.status()).toBe(403)
  expect((await res.json()).error).toBe('read_only')
})

test('a read-only session never fetches the editor chunk', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname)
  })
  await page.goto('/view/README.md')
  await expect(page.locator('.file-head')).toBeVisible()
  await page.waitForLoadState('networkidle')
  // Past the longest preload delay (2 s), to be sure nothing is scheduled.
  await page.waitForTimeout(3000)
  expect(scripts.filter((p) => p.includes('CodeEditor'))).toHaveLength(0)
})
