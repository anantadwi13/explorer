import { test, expect } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Horizontal scroll in wrap-off mode. The sample repo has no long lines, so
// this spec builds its own repo and serves it on a separate port.
const BASE = 'http://127.0.0.1:8719'
let dir = ''
let sha = ''
let server: ChildProcess

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'explorer-hscroll-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', '-c', 'commit.gpgsign=false', ...args])
      .toString()
      .trim()
  const lines = Array.from({ length: 80 }, (_, i) => `line ${i + 1}`)
  const save = () => writeFileSync(join(dir, 'long.txt'), lines.join('\n') + '\n')
  git('init', '-q')
  save()
  git('add', '.')
  git('commit', '-qm', 'add file')
  // Three hunks of different widths, so the shorter ones must stretch.
  lines[4] = 'wide '.repeat(120)
  lines[39] = 'short'
  lines[74] = 'medium '.repeat(40)
  save()
  git('commit', '-qam', 'edit three places')
  sha = git('rev-parse', 'HEAD')

  server = spawn(resolve(__dirname, '../../explorer'), [dir, '--host', '127.0.0.1', '--port', '8719'])
  await expect.poll(() => fetch(`${BASE}/api/git/info`).then((r) => r.ok, () => false)).toBe(true)
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('explorer.wrap', 'off'))
})

test('diff hunks share one scroll and stay pinned at the far end', async ({ page }) => {
  await page.goto(`${BASE}/git/commits/${sha}`)
  const toggle = page.locator('.filediff-toggle')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(page.locator('.diff-hunk')).toHaveCount(3)

  const r = await page.locator('.filediff-body').evaluate((el) => {
    el.scrollLeft = el.scrollWidth
    // Measure from inside the box's border, where the gutters pin.
    const left = el.getBoundingClientRect().left + el.clientLeft
    const x = (n: Element) => Math.round(n.getBoundingClientRect().left - left)
    const hunks = [...el.querySelectorAll('.diff-hunk')]
    return {
      scrolled: el.scrollLeft,
      gutters: hunks.map((h) => x(h.querySelector('.diff-gutter-old')!)),
      headers: hunks.map((h) => x(h.querySelector('.diff-hunk-header > span')!)),
    }
  })
  expect(r.scrolled).toBeGreaterThan(0)
  expect(r.gutters).toEqual([0, 0, 0])
  for (const header of r.headers) expect(header).toBeGreaterThanOrEqual(0)
})

test('blame metadata and gutter stay pinned at the far end', async ({ page }) => {
  await page.goto(`${BASE}/view/long.txt?view=blame`)
  await expect(page.locator('.blame-meta-sha').first()).toBeVisible()

  const r = await page.locator('.blame-view').evaluate((el) => {
    el.scrollLeft = el.scrollWidth
    const left = el.getBoundingClientRect().left
    const x = (n: Element) => Math.round(n.getBoundingClientRect().left - left)
    const chunks = [...el.querySelectorAll('.blame-chunk')]
    return {
      scrolled: el.scrollLeft,
      meta: chunks.map((c) => x(c.querySelector('.blame-chunk-meta')!)),
      gutter: chunks.map((c) => x(c.querySelector('.blame-gutter')!)),
    }
  })
  expect(r.scrolled).toBeGreaterThan(0)
  expect(r.meta.length).toBeGreaterThan(1)
  for (const meta of r.meta) expect(meta).toBeLessThan(5)
  for (const gutter of r.gutter) {
    expect(gutter).toBeGreaterThanOrEqual(240)
    expect(gutter).toBeLessThan(245)
  }
})

test('the leftmost pinned cells cover the gap to the panel edge', async ({ page }) => {
  const covered = (selector: string) =>
    expect(page.locator(selector).first()).toHaveCSS('box-shadow', /-[34]px 0px/)

  await page.goto(`${BASE}/view/long.txt`)
  await covered('.code-block.wrap-off .line-no')
  await page.goto(`${BASE}/view/long.txt?view=blame`)
  await covered('.blame-view.wrap-off .blame-chunk-meta')
  await covered('.blame-view.wrap-off .blame-gutter')
})

// A fractional row height leaves hairlines in the gutter at scaled displays.
test('code and blame rows are a whole number of pixels tall', async ({ page }) => {
  await page.goto(`${BASE}/view/long.txt`)
  await expect(page.locator('.code-block')).toHaveCSS('line-height', '20px')
  await page.goto(`${BASE}/view/long.txt?view=blame`)
  await expect(page.locator('.blame-chunk-body').first()).toHaveCSS('line-height', '20px')
})

// Headless browsers do not draw the overscroll stretch, so check the setting.
test('code, blame and diff areas do not rubber-band sideways', async ({ page }) => {
  const off = (selector: string) =>
    expect(page.locator(selector).first()).toHaveCSS('overscroll-behavior-x', 'none')

  await page.goto(`${BASE}/view/long.txt`)
  await off('.code-block.wrap-off')
  await page.goto(`${BASE}/view/long.txt?view=blame`)
  await off('.blame-view.wrap-off')
  await page.goto(`${BASE}/git/commits/${sha}`)
  const toggle = page.locator('.filediff-toggle')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await off('.filediff-body.wrap-off')
})
