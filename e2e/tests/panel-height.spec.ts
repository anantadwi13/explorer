import { test, expect } from '@playwright/test'

test('code and blame panels end at the last line of a short file', async ({ page }) => {
  await page.goto('/view/b/new.txt')
  for (const [tab, content] of [['Code', '.code-block'], ['Blame', '.blame-view']]) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.locator(content)).toBeVisible()
    await expect
      .poll(async () => {
        const panel = await page.locator('.vw-text').boundingBox()
        const inner = await page.locator(content).boundingBox()
        return Math.round(panel!.height - inner!.height)
      })
      .toBeLessThanOrEqual(2) // borders
    // One border, on the scrolling box, rounded so the gutter stays inside.
    await expect(page.locator('.vw-text')).toHaveCSS('border-top-width', '0px')
    await expect(page.locator(content)).toHaveCSS('border-top-width', '1px')
    await expect(page.locator(content)).toHaveCSS('border-bottom-left-radius', /^[1-9]/)
  }
})
