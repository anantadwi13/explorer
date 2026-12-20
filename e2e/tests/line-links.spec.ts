import { test, expect } from '@playwright/test'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test('selecting lines updates the URL and survives a tab switch', async ({ page }) => {
  await page.goto('/view/README.md?view=code')
  await page.getByRole('link', { name: 'Line 1', exact: true }).click()
  await page.getByRole('link', { name: 'Line 3', exact: true }).click({ modifiers: ['Shift'] })
  await expect(page).toHaveURL(/#L1-L3$/)
  await expect(page.locator('.line-text.is-selected')).toHaveCount(3)

  await page.getByRole('tab', { name: 'Blame' }).click()
  await expect(page).toHaveURL(/view=blame#L1-L3$/)
  await expect(page.locator('.blame-line-text.is-selected')).toHaveCount(3)
})

test('copy permalink pins the commit and warns about local changes', async ({ page }) => {
  await page.goto('/view/README.md#L3')
  await expect(page.locator('.line-text.is-selected')).toHaveCount(1)
  await page.getByRole('button', { name: 'Copy permalink' }).click()
  await expect(page.getByText('This file has local changes')).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toMatch(/\/view\/README\.md\?view=code&ref=[0-9a-f]{40}#L3$/)
})

test('an untracked file has no permalink', async ({ page }) => {
  await page.goto('/view/untracked.txt#L1')
  await expect(page.locator('.line-text.is-selected')).toHaveCount(1)
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('button', { name: 'Copy permalink' })).toHaveCount(0)
})

test('a hunk header opens the lines at that commit in a new tab', async ({ page }) => {
  await page.goto('/git/commits')
  await page.locator('a.commit-subject').first().click()
  const header = page.locator('.diff-hunk-header a').first()
  await expect(header).toBeVisible()
  const [opened] = await Promise.all([page.waitForEvent('popup'), header.click()])
  await expect(opened).toHaveURL(/view=code&ref=[0-9a-f]{40}.*#L\d+/)
  await expect(opened.locator('.line-text.is-selected').first()).toBeInViewport()
})

test('opening a line link scrolls to it', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 200 })
  for (const view of ['code', 'blame']) {
    await page.goto(`/view/README.md?view=${view}#L5`)
    await expect(page.locator('[data-first-selected]'), view).toBeInViewport()
  }
})
