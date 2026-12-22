import { test, expect, devices, type Page } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AUTH_PASSWORD } from '../auth-password'

// PDF preview. One binary with a password and --write (so the editor can be
// checked against the Content-Security-Policy), serving a throwaway git repo.
const BASE = 'http://127.0.0.1:8724'
let dir = ''
let firstCommit = ''
let server: ChildProcess

// A PDF of `pages` pages, each with `padding` bytes of comment, so that a page
// far from the start needs a request of its own.
function bigPdf(pages: number, padding: number): Buffer {
  const objects: string[] = []
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(' ')
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  for (let i = 0; i < pages; i++) {
    const draw = `BT /F1 24 Tf 72 700 Td (Page ${i + 1}) Tj ET\n%${'x'.repeat(padding)}\n`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
        `/Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    )
    objects.push(`<< /Length ${draw.length} >>\nstream\n${draw}endstream`)
  }
  let out = '%PDF-1.7\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  out += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', ...args], { cwd: dir })
    .toString()
    .trim()

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'explorer-pdf-'))
  cpSync(resolve(__dirname, '../../testdata/pdf'), dir, { recursive: true })
  writeFileSync(join(dir, 'versioned.pdf'), bigPdf(2, 0))
  writeFileSync(join(dir, 'notes.md'), '# Notes\n\n![remote](https://example.invalid/a.png)\n')
  git('init', '-q')
  git('add', '.')
  git('commit', '-q', '-m', 'first')
  firstCommit = git('rev-parse', 'HEAD')
  writeFileSync(join(dir, 'versioned.pdf'), bigPdf(5, 0))
  server = spawn(resolve(__dirname, '../../explorer'), [dir, '--write', '--host', '127.0.0.1', '--port', '8724'], {
    env: { ...process.env, EXPLORER_PASSWORD: AUTH_PASSWORD },
  })
  await expect.poll(() => fetch(`${BASE}/`).then((r) => r.ok, () => false)).toBe(true)
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

// Every test fails on a policy violation or an uncaught error.
let problems: string[] = []
async function watch(page: Page) {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('Content Security Policy')) problems.push(m.text())
  })
}
test.afterEach(() => expect(problems).toEqual([]))

async function open(page: Page, path: string) {
  await watch(page)
  await page.goto(`${BASE}/login?next=${encodeURIComponent('/view/' + path)}`)
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
}

const count = (page: Page) => page.locator('.pdf-count')
const firstPage = (page: Page) => page.locator('.pdf-page[data-page="1"]')
const width = async (page: Page) => (await firstPage(page).boundingBox())!.width

// Whether page 1 has been drawn with something other than white.
const inked = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.pdf-page[data-page="1"] canvas')
    if (!c) return false
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i] < 128) return true
    return false
  })

const toEnd = (page: Page) => page.locator('.pdf-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight))

test('a PDF opens in the Preview tab, fitted to the width', async ({ page }) => {
  await open(page, 'sample.pdf')
  await expect(count(page)).toHaveText('1 / 3')
  await expect.poll(() => inked(page)).toBe(true)
  await expect(page.getByRole('tab')).toHaveText(['Preview'])
  await expect(page.getByRole('button', { name: /Wrap lines/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  const box = (await page.locator('.pdf-scroll').boundingBox())!
  expect(await width(page)).toBeGreaterThan(box.width - 60)
  // The buttons look small but take a tap over 44px.
  for (const name of ['Zoom out', 'Zoom in', 'Fit width']) {
    const button = page.getByRole('button', { name })
    expect(
      await button.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const y = r.top + r.height / 2
        return [y - 21, y + 21].every((at) => el.contains(document.elementFromPoint(r.left + r.width / 2, at)))
      }),
    ).toBe(true)
  }
  await page.screenshot({ path: 'test-results/pdf-desktop.png' })
})

test('zoom buttons and ctrl+wheel', async ({ page }) => {
  await open(page, 'sample.pdf')
  await expect.poll(() => inked(page)).toBe(true)
  const fit = await width(page)
  const header = (await page.locator('.file-head').boundingBox())!
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(() => width(page)).toBeCloseTo(fit * 1.25, -1)
  // Redrawn at the new size, not only stretched.
  await expect
    .poll(() => page.evaluate(() => document.querySelector('canvas')!.width))
    .toBeGreaterThan(fit * 1.2)
  expect(await page.locator('.pdf-scroll').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect((await page.locator('.file-head').boundingBox())!.width).toBe(header.width)
  await expect(page.locator('.pdf-level')).toHaveText('125%')
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.locator('.pdf-toolbar').screenshot({ path: 'test-results/pdf-toolbar-dark.png' })
  await page.getByRole('button', { name: 'Fit' }).click()
  await expect.poll(() => width(page)).toBeCloseTo(fit, 0)

  await page.locator('.pdf-scroll').hover()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect.poll(() => width(page)).toBeGreaterThan(fit * 1.2)
})

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7']
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

  test('two fingers zoom the document and not the page', async ({ page }) => {
    await open(page, 'sample.pdf')
    await expect.poll(() => inked(page)).toBe(true)
    await page.locator('.pdf-viewer').screenshot({ path: 'test-results/pdf-mobile.png' })
    const fit = await width(page)
    const box = (await page.locator('.pdf-scroll').boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spread?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: spread === undefined ? [] : [{ x: x - spread, y, id: 1 }, { x: x + spread, y, id: 2 }],
      })
    await touch('touchStart', 40)
    for (let spread = 50; spread <= 80; spread += 10) await touch('touchMove', spread)
    await touch('touchEnd')
    await expect.poll(() => width(page)).toBeCloseTo(fit * 2, -1)
    expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1)
    // The spot between the fingers stayed there: the page was centred, and is.
    const after = (await firstPage(page).boundingBox())!
    expect(after.x + after.width / 2).toBeCloseTo(x, -1)
    await page.screenshot({ path: 'test-results/pdf-mobile-zoomed.png' })
  })
})

test('a long document draws only the pages near the view', async ({ page }) => {
  await open(page, 'long.pdf')
  await expect(count(page)).toHaveText('1 / 200')
  await expect.poll(() => inked(page)).toBe(true)
  expect(await page.locator('.pdf-page canvas').count()).toBeLessThan(8)
  await toEnd(page)
  await expect(count(page)).toHaveText('200 / 200')
  await expect(page.locator('.pdf-page[data-page="200"] canvas')).toHaveCount(1)
  await expect(page.locator('.pdf-page[data-page="1"] canvas')).toHaveCount(0)
  expect(await page.locator('.pdf-page canvas').count()).toBeLessThan(8)
})

test('changing the width keeps the page being read', async ({ page }) => {
  await open(page, 'long.pdf')
  await expect.poll(() => inked(page)).toBe(true)
  // Chrome keeps the position on its own; not every browser does.
  await page.addStyleTag({ content: '.pdf-scroll { overflow-anchor: none }' })
  await page.locator('.pdf-page[data-page="50"]').evaluate((el) => el.scrollIntoView())
  await expect(count(page)).toHaveText(/^50 /)
  // How far the top of page 50 is from the top of the view.
  const offset = () =>
    page.locator('.pdf-page[data-page="50"]').evaluate((el) => {
      return el.getBoundingClientRect().top - el.closest('.pdf-scroll')!.getBoundingClientRect().top
    })
  expect(Math.abs(await offset())).toBeLessThan(20)
  const wide = await width(page)
  await page.setViewportSize({ width: 900, height: 720 })
  await expect.poll(() => width(page)).toBeLessThan(wide - 100)
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(20)
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect.poll(() => width(page)).toBeCloseTo(wide, 0)
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(20)
})

test('character maps and fonts are loaded for CJK text', async ({ page }) => {
  const assets: number[] = []
  page.on('response', (r) => {
    if (r.url().includes('/pdfjs/')) assets.push(r.status())
  })
  await open(page, 'non-latin.pdf')
  await expect(count(page)).toHaveText('1 / 3')
  await expect.poll(() => inked(page)).toBe(true)
  expect(assets.length).toBeGreaterThan(0)
  expect(assets.every((s) => s === 200)).toBe(true)
  await page.screenshot({ path: 'test-results/pdf-cjk.png' })
})

test('password-protected and damaged files offer Download', async ({ page }) => {
  await open(page, 'password.pdf')
  await expect(page.getByRole('alert')).toContainText('password-protected')
  await expect(page.getByRole('alert').getByRole('link', { name: 'Download' })).toBeVisible()
  await page.goto(`${BASE}/view/damaged.pdf`)
  await expect(page.getByRole('alert')).toContainText('damaged')
})

test('a PDF over 5 MB is read in ranges; a change while open asks to reload', async ({ page }) => {
  const file = join(dir, 'big.pdf')
  writeFileSync(file, bigPdf(60, 150_000))
  const statuses: number[] = []
  page.on('response', (r) => {
    if (r.url().endsWith('/raw/big.pdf')) statuses.push(r.status())
  })
  await open(page, 'big.pdf')
  await expect(count(page)).toHaveText('1 / 60')
  await expect.poll(() => inked(page)).toBe(true)
  expect(statuses.length).toBeGreaterThan(0)
  expect(statuses.every((s) => s === 206)).toBe(true)
  // Opening does not read the whole file. (PDF.js looks up the page list, which
  // this file scatters, so it reads more than the first page's share.)
  expect(statuses.length * 65536).toBeLessThan(bigPdf(60, 150_000).length * 0.6)

  writeFileSync(file, bigPdf(61, 150_000))
  await toEnd(page)
  await expect(page.getByRole('alert')).toContainText('changed')
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(count(page)).toHaveText('1 / 61')
})

test('a session that ends while reading goes to the login screen', async ({ page, context }) => {
  writeFileSync(join(dir, 'session.pdf'), bigPdf(60, 150_000))
  await open(page, 'session.pdf')
  await expect.poll(() => inked(page)).toBe(true)
  await context.clearCookies()
  await toEnd(page)
  await expect(page).toHaveURL(/\/login\?next=/)
})

test('?ref= shows the file as committed', async ({ page }) => {
  await open(page, 'versioned.pdf')
  await expect(count(page)).toHaveText('1 / 5')
  await page.goto(`${BASE}/view/versioned.pdf?ref=${firstCommit}`)
  await expect(count(page)).toHaveText('1 / 2')
  await expect.poll(() => inked(page)).toBe(true)
})

test('the policy does not get in the way of the theme, markdown or the editor', async ({ page }) => {
  await open(page, 'notes.md')
  await expect(page.getByRole('heading', { name: 'Notes' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', /light|dark/)
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.locator('.cm-content')).toBeVisible()
})

test('full screen covers the page and Back or Escape leaves it', async ({ page }) => {
  await watch(page)
  await page.setViewportSize({ width: 390, height: 760 })
  await open(page, 'sample.pdf')
  const viewer = page.locator('.pdf-viewer')
  const height = async () => (await viewer.boundingBox())!.height
  await expect.poll(() => inked(page)).toBe(true)
  const url = page.url()

  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(height).toBe(760)
  await page.goBack()
  await expect.poll(height).toBeLessThan(600)
  expect(page.url()).toBe(url)

  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(height).toBe(760)
  await page.keyboard.press('Escape')
  await expect.poll(height).toBeLessThan(600)
  expect(page.url()).toBe(url)

  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(height).toBe(760)
  await page.getByRole('button', { name: 'Exit full screen' }).click()
  await expect.poll(height).toBeLessThan(600)
  expect(page.url()).toBe(url)
  expect(problems).toEqual([])
})
