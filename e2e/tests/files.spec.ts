import { test, expect } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AUTH_PASSWORD } from '../auth-password'

// File management (write mode). The binary runs with --write on its own port
// and serves a throwaway folder under the OS temp dir, so no tracked file is
// ever created, renamed or deleted.
const BASE = 'http://127.0.0.1:8722'
// The read-only no-repo server of the "no-repo" project.
const READ_ONLY = 'http://127.0.0.1:8718'
let dir = ''
let server: ChildProcess

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'explorer-files-'))
  server = spawn(resolve(__dirname, '../../explorer'), [dir, '--write', '--host', '127.0.0.1', '--port', '8722'], {
    env: { ...process.env, EXPLORER_PASSWORD: AUTH_PASSWORD },
  })
  await expect.poll(() => fetch(`${BASE}/`).then((r) => r.ok, () => false)).toBe(true)
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

const at = (...p: string[]) => join(dir, ...p)

test.beforeEach(async ({ page }) => {
  for (const e of readdirSync(dir)) rmSync(at(e), { recursive: true, force: true })
  writeFileSync(at('old-name.md'), '# Old\n')
  mkdirSync(at('victim', 'inner'), { recursive: true })
  writeFileSync(at('victim', 'a.txt'), 'a')
  writeFileSync(at('victim', 'inner', 'b.txt'), 'b')
  await page.goto(`${BASE}/login`)
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('the + button creates a new file and opens it', async ({ page }) => {
  await page.getByRole('button', { name: 'Add' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add to /' })
  await dialog.getByRole('button', { name: 'New file' }).click()
  await dialog.getByLabel('New file name').fill('created.md')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(page).toHaveURL(`${BASE}/view/created.md`)
  expect(readFileSync(at('created.md'), 'utf8')).toBe('')
  await expect(page.getByRole('tree').getByText('created.md')).toBeVisible()
})

test('the + button creates a folder and opens it; a taken name keeps the dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Add' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'New folder' }).click()
  await dialog.getByLabel('New folder name').fill('victim')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog.getByRole('alert')).toContainText('already taken')
  await expect(dialog.getByLabel('New folder name')).toHaveValue('victim')

  await dialog.getByLabel('New folder name').fill('fresh')
  await dialog.getByLabel('New folder name').press('Enter')
  await expect(page).toHaveURL(`${BASE}/view/fresh/`)
  expect(existsSync(at('fresh'))).toBe(true)
  // adding inside it is titled with the folder
  await page.getByRole('button', { name: 'Add' }).click()
  dialog = page.getByRole('dialog', { name: 'Add to fresh/' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('renaming the viewed file moves the URL without a new history entry', async ({ page }) => {
  await page.goto(`${BASE}/view/old-name.md`)
  const historyBefore = await page.evaluate(() => history.length)
  await page.getByRole('button', { name: 'Actions for old-name.md' }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  const field = page.getByLabel('New name')
  await expect(field).toHaveValue('old-name.md')
  await field.fill('new-name.md')
  await field.press('Enter')
  await expect(page).toHaveURL(`${BASE}/view/new-name.md`)
  expect(await page.evaluate(() => history.length)).toBe(historyBefore)
  expect(existsSync(at('old-name.md'))).toBe(false)
  expect(readFileSync(at('new-name.md'), 'utf8')).toBe('# Old\n')
  await expect(page.locator('.md-body')).toContainText('Old')
})

test('deleting a folder asks for its path and then removes it', async ({ page }) => {
  await page.goto(`${BASE}/`)
  await page.getByRole('button', { name: 'Actions for victim' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Delete victim permanently?')
  await expect(dialog).toContainText('contains 2 files')
  const del = dialog.getByRole('button', { name: 'Delete' })
  await expect(del).toBeDisabled()
  await dialog.getByLabel('Type victim to confirm').fill('victi')
  await expect(del).toBeDisabled()
  await dialog.getByLabel('Type victim to confirm').fill('victim')
  await expect(del).toBeEnabled()
  await del.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Actions for victim' })).toHaveCount(0)
  expect(existsSync(at('victim'))).toBe(false)
})

test('deleting the viewed file lands on its folder', async ({ page }) => {
  await page.goto(`${BASE}/view/victim/a.txt`)
  await page.getByRole('button', { name: 'Actions for a.txt' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByLabel('Type victim/a.txt to confirm').fill('victim/a.txt')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page).toHaveURL(`${BASE}/view/victim/`)
  await expect(page.getByRole('button', { name: 'Actions for inner' })).toBeVisible()
  expect(existsSync(at('victim', 'a.txt'))).toBe(false)
})

test('on a phone the + button and the menus are at least 44px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto(`${BASE}/`)
  const box = async (name: string) => (await page.getByRole('button', { name }).first().boundingBox())!
  const add = await box('Add')
  expect(add.width).toBeGreaterThanOrEqual(44)
  expect(add.height).toBeGreaterThanOrEqual(44)
  const more = await box('Actions for victim')
  expect(more.width).toBeGreaterThanOrEqual(44)
  expect(more.height).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Add' }).click()
  const btn = (await page.getByRole('button', { name: 'New file' }).boundingBox())!
  expect(btn.height).toBeGreaterThanOrEqual(44)
})

test('a read-only server shows neither + nor menus', async ({ page }) => {
  await page.goto(`${READ_ONLY}/`)
  await expect(page.locator('.row').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Actions for/ })).toHaveCount(0)
  const r = await page.request.post(`${READ_ONLY}/api/create`, { data: { path: 'x', type: 'file' } })
  expect(r.status()).toBe(403)
  expect((await r.json()).error).toBe('read_only')
})
