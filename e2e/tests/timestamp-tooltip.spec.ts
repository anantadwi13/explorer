import { test, expect } from '@playwright/test'

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/

test.use({ timezoneId: 'Asia/Jakarta' })

test.describe('mouse', () => {
  test('hovering a folder row date shows the local timestamp; clicking opens the file', async ({ page }) => {
    await page.goto('/view/')
    const date = page.locator('a.row[href$="/view/README.md"] time')
    await date.hover()
    await expect(page.getByRole('tooltip')).toHaveText(RFC3339)
    await expect(page.getByRole('tooltip')).toContainText('+07:00')
    await date.click()
    await expect(page).toHaveURL(/\/view\/README\.md$/)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })
})

test.describe('touch, wide screen', () => {
  test.use({ hasTouch: true, viewport: { width: 1000, height: 700 } })

  test('tapping a folder row date opens the file', async ({ page }) => {
    await page.goto('/view/')
    await page.locator('a.row[href$="/view/README.md"] time').tap()
    await expect(page).toHaveURL(/\/view\/README\.md$/)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })
})

test.describe('touch, narrow screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 720 } })

  test('tapping a time shows a tooltip inside the viewport', async ({ page }) => {
    for (const [url, selector] of [
      ['/view/README.md', '.file-head-sub time'],
      ['/view/README.md', '.file-last-commit-time time'],
      ['/git/commits', '.commit-time time'],
      ['/view/b/new.txt?view=blame', '.blame-meta-time time'],
    ]) {
      await page.goto(url)
      await page.locator(selector).first().tap()
      const tooltip = page.getByRole('tooltip')
      await expect(tooltip, selector).toHaveText(RFC3339)
      const box = (await tooltip.boundingBox())!
      expect(box.x, selector).toBeGreaterThanOrEqual(0)
      expect(box.y, selector).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, selector).toBeLessThanOrEqual(390)

      await page.touchscreen.tap(5, 700)
      await expect(tooltip, selector).toHaveCount(0)
    }
  })
})
