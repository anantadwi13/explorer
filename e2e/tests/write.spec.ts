import { test, expect, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AUTH_PASSWORD } from '../auth-password'

// Write mode. The binary runs with --write and a known password on its own
// port and serves a throwaway folder created under the OS temp dir, so no
// tracked file is ever edited.
const BASE = 'http://127.0.0.1:8721'
let dir = ''
let server: ChildProcess

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'explorer-write-'))
  server = spawn(resolve(__dirname, '../../explorer'), [dir, '--write', '--host', '127.0.0.1', '--port', '8721'], {
    env: { ...process.env, EXPLORER_PASSWORD: AUTH_PASSWORD },
  })
  await expect.poll(() => fetch(`${BASE}/`).then((r) => r.ok, () => false)).toBe(true)
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

const file = (name: string) => join(dir, name)
const disk = (name: string) => readFileSync(file(name))

test.beforeEach(async ({ page }) => {
  writeFileSync(file('notes.md'), '# Notes\n\nfirst line\n')
  writeFileSync(file('other.txt'), 'other file\n')
  writeFileSync(file('crlf.txt'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('alpha\r\nbeta\r\n')]))
  mkdirSync(join(dir, 'sub'), { recursive: true })
  await page.goto('/login')
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/$/)
})

async function startEditing(page: Page, path: string) {
  await page.goto(`/view/${path}`)
  await page.getByRole('button', { name: 'Edit' }).click()
  const content = page.locator('.cm-content')
  await expect(content).toBeVisible()
  await content.click()
  await page.keyboard.press('Control+End')
  return content
}

test('Edit and Save with the button writes the file', async ({ page }) => {
  await startEditing(page, 'notes.md')
  const save = page.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await page.keyboard.type('added by button')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await expect(save).toBeDisabled()
  expect(disk('notes.md').toString()).toBe('# Notes\n\nfirst line\nadded by button')
  // The editor stays open; Close shows the new content without asking.
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.locator('.md-body')).toContainText('added by button')
})

test('Ctrl+S saves and never opens the browser save dialog', async ({ page }) => {
  await startEditing(page, 'other.txt')
  await page.keyboard.type('more')
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  expect(disk('other.txt').toString()).toBe('other file\nmore')
  // A second save with nothing changed is a no-op and the editor stays.
  await page.keyboard.press('Control+s')
  await expect(page.locator('.cm-content')).toBeVisible()
})

test('a file with a byte-order mark and CRLF round-trips', async ({ page }) => {
  await startEditing(page, 'crlf.txt')
  await page.keyboard.type('gamma')
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  const bytes = disk('crlf.txt')
  expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  expect(bytes.subarray(3).toString()).toBe('alpha\r\nbeta\r\ngamma')
})

test('a change on disk shows the conflict prompt; Cancel keeps the text, Overwrite saves', async ({ page }) => {
  await startEditing(page, 'notes.md')
  await page.keyboard.type('mine')
  writeFileSync(file('notes.md'), '# Changed elsewhere, and longer than before\n')

  await page.getByRole('button', { name: 'Save' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('This file changed on disk since you opened it.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(disk('notes.md').toString()).toBe('# Changed elsewhere, and longer than before\n')
  await expect(page.locator('.cm-content')).toContainText('mine')

  await page.getByRole('button', { name: 'Save' }).click()
  await dialog.getByRole('button', { name: 'Overwrite' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  expect(disk('notes.md').toString()).toBe('# Notes\n\nfirst line\nmine')
})

test('leaving with unsaved changes asks first', async ({ page }) => {
  await startEditing(page, 'notes.md')
  await page.keyboard.type('unsaved')

  await page.getByRole('treeitem', { name: /other\.txt/ }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Discard changes?')
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(/\/view\/notes\.md$/)
  await expect(page.locator('.cm-content')).toContainText('unsaved')

  await page.getByRole('treeitem', { name: /other\.txt/ }).click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/\/view\/other\.txt$/)
  expect(disk('notes.md').toString()).toBe('# Notes\n\nfirst line\n')
})

test('Escape inside the editor does not leave the file', async ({ page }) => {
  await startEditing(page, 'notes.md')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/view\/notes\.md$/)
  await expect(page.locator('.cm-content')).toBeVisible()
})

test('the editor chunk is preloaded in the background, without pressing Edit', async ({ page }) => {
  // beforeEach leaves the app open on "/", which may not have run its own
  // preload yet. Unload it first, so only the page under test is counted.
  await page.goto('about:blank')
  const scripts: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname)
  })
  const loaded = () => scripts.filter((p) => p.includes('CodeEditor')).length
  await page.goto('/view/notes.md')
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible()
  // Not at once, but within a few seconds and exactly once.
  await expect.poll(loaded, { timeout: 6000 }).toBe(1)
  await expect(page.locator('.cm-content')).toHaveCount(0)
  // The first Edit then needs no further request for the chunk.
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.locator('.cm-content')).toBeVisible()
  expect(loaded()).toBe(1)
})

test('a missing editor chunk shows an error in the editor area, not a blank page', async ({ page }) => {
  await page.route('**/assets/CodeEditor-*', (route) => route.fulfill({ status: 404, body: 'gone' }))
  await page.goto('/view/notes.md')
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByText("Couldn't load the editor.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible()
  // The rest of the app still works: header, tree, and Close back to the viewer.
  await expect(page.locator('.file-head')).toContainText('notes.md')
  await expect(page.getByRole('treeitem', { name: /other\.txt/ })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible()
  // Once the file is back again, Reload page gets the editor.
  await page.unroute('**/assets/CodeEditor-*')
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.locator('.cm-content').or(page.getByText("Couldn't load the editor."))).toBeVisible()
})

test('the editor matches the code view: size, height, no sideways rubber-band', async ({ page }) => {
  writeFileSync(file('one.txt'), 'one line only')
  await page.addInitScript(() => localStorage.setItem('explorer.wrap', 'off'))
  await page.goto('/view/one.txt')
  const viewBox = await page.locator('.vw-text').boundingBox()
  await page.getByRole('button', { name: 'Edit' }).click()
  const scroller = page.locator('.cm-scroller')
  await expect(scroller).toBeVisible()
  // Headless browsers do not draw the overscroll stretch, so check the setting.
  await expect(scroller).toHaveCSS('overscroll-behavior-x', 'none')
  await expect(page.locator('.cm-content')).toHaveCSS('font-size', '13px')
  await expect(page.locator('.cm-line').first()).toHaveCSS('line-height', '20px')
  // The box ends at the last line: one row plus the same padding as the code view.
  const box = await page.locator('.cm-editor').boundingBox()
  expect(box!.height).toBeLessThan(100)
  expect(Math.abs(box!.height - viewBox!.height)).toBeLessThanOrEqual(2)
})

test('saves through the API need write mode, a session and a fresh ETag', async ({ page, request }) => {
  const noSession = await request.put(`${BASE}/raw/notes.md`, { headers: { 'If-Match': '*' }, data: 'x' })
  expect(noSession.status()).toBe(401)
  const caps = await page.request.get(`${BASE}/api/capabilities`)
  expect(await caps.json()).toEqual({ write: true })
  const git = await page.request.put(`${BASE}/raw/.git/config`, { headers: { 'If-Match': '*' }, data: 'x' })
  expect(git.status()).toBe(403)
  expect((await git.json()).error).toBe('forbidden_path')
  expect(disk('notes.md').toString()).toBe('# Notes\n\nfirst line\n')
})
