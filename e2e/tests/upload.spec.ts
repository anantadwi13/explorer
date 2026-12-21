import { test, expect, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AUTH_PASSWORD } from '../auth-password'

// Resumable upload (write mode). The binary runs with --write on its own port
// and serves a throwaway copy of testdata/, so no tracked file is touched.
const BASE = 'http://127.0.0.1:8723'
const MB = 1024 * 1024
let dir = ''
let scratch = ''
let server: ChildProcess

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'explorer-upload-'))
  scratch = mkdtempSync(join(tmpdir(), 'explorer-upload-src-'))
  server = spawn(resolve(__dirname, '../../explorer'), [dir, '--write', '--host', '127.0.0.1', '--port', '8723'], {
    env: { ...process.env, EXPLORER_PASSWORD: AUTH_PASSWORD },
  })
  await expect.poll(() => fetch(`${BASE}/`).then((r) => r.ok, () => false)).toBe(true)
})

test.afterAll(() => {
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
})

const at = (...p: string[]) => join(dir, ...p)

// A file on the "device": outside the served folder.
function device(name: string, size: number, fill = 7): string {
  const p = join(scratch, name)
  writeFileSync(p, Buffer.alloc(size, fill))
  return p
}

test.beforeEach(async ({ page }) => {
  for (const e of readdirSync(dir)) rmSync(at(e), { recursive: true, force: true })
  cpSync(resolve(__dirname, '../../testdata'), dir, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => !src.includes('sample-repo'),
  })
  mkdirSync(at('photos'), { recursive: true })
  writeFileSync(at('photos', 'cat.jpg'), 'old cat')
  await page.goto(`${BASE}/login`)
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/$/)
})

async function chooseFile(page: Page, folderTitle: string, path: string) {
  await page.getByRole('button', { name: 'Add' }).click()
  const dialog = page.getByRole('dialog', { name: folderTitle })
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Upload file' }).click()
  await (await chooser).setFiles(path)
}

test('uploads a small file into the viewed folder and opens it', async ({ page }) => {
  const src = device('notes-new.txt', 3000, 65) // "AAAA…"
  await page.goto(`${BASE}/view/photos/`)
  await chooseFile(page, 'Add to photos/', src)
  await expect(page).toHaveURL(`${BASE}/view/photos/notes-new.txt`)
  expect(readFileSync(at('photos', 'notes-new.txt')).equals(readFileSync(src))).toBe(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('tree').getByText('notes-new.txt')).toBeVisible()
  // nothing is left unfinished and the reserved folder never shows
  await page.goto(`${BASE}/`)
  await expect(page.getByRole('main').getByText('README.md').first()).toBeVisible()
  await expect(page.getByText('.explorer')).toHaveCount(0)
  const list = await (await page.request.get(`${BASE}/api/upload`)).json()
  expect(list.uploads).toEqual([])
})

test('asks before replacing an existing file and replaces it after Replace', async ({ page }) => {
  const src = device('cat.jpg', 5000, 9)
  const puts: string[] = []
  page.on('request', (r) => r.method() === 'PUT' && r.url().includes('/api/upload/') && puts.push(r.url()))
  await page.goto(`${BASE}/view/photos/`)
  await chooseFile(page, 'Add to photos/', src)
  await expect(page.getByRole('alertdialog').filter({ hasText: 'cat.jpg already exists in photos/. Replace it?' })).toBeVisible()
  expect(puts).toEqual([]) // nothing was sent yet
  expect(readFileSync(at('photos', 'cat.jpg'), 'utf8')).toBe('old cat')
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page).toHaveURL(`${BASE}/view/photos/cat.jpg`)
  expect(readFileSync(at('photos', 'cat.jpg')).equals(readFileSync(src))).toBe(true)
})

test('Cancel at the question leaves the old file and starts nothing', async ({ page }) => {
  const src = device('cat.jpg', 5000, 9)
  await page.goto(`${BASE}/view/photos/`)
  await chooseFile(page, 'Add to photos/', src)
  await expect(page.getByRole('alertdialog').filter({ hasText: 'cat.jpg already exists in photos/. Replace it?' })).toBeVisible()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(readFileSync(at('photos', 'cat.jpg'), 'utf8')).toBe('old cat')
  const list = await (await page.request.get(`${BASE}/api/upload`)).json()
  expect(list.uploads).toEqual([])
})

test('a file over 100 MB is refused without any upload request', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (r) => r.url().includes('/api/upload') && calls.push(r.method() + ' ' + r.url()))
  await page.goto(`${BASE}/`)
  await page.getByRole('button', { name: 'Add' }).click()
  // a generated File, not one on disk
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!
    const dt = new DataTransfer()
    dt.items.add(new File([new ArrayBuffer(150 * 1024 * 1024)], 'huge.bin'))
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(page.getByRole('alert')).toContainText('larger than 100 MB')
  expect(calls).toEqual([])
})

test('continues after a reload and sends only the rest', async ({ page }) => {
  const src = device('video.bin', 8 * MB, 3) // two 4 MiB chunks
  const seen: string[] = []
  // The second chunk never gets through, as if the connection were gone.
  await page.route('**/api/upload/*?offset=*', (route) => {
    const url = route.request().url()
    if (route.request().method() === 'PUT' && url.includes(`offset=${4 * MB}`)) return route.abort()
    return route.continue()
  })
  await page.goto(`${BASE}/`)
  await chooseFile(page, 'Add to /', src)
  await expect.poll(async () => (await (await page.request.get(`${BASE}/api/upload`)).json()).uploads[0]?.received).toBe(4 * MB)
  const id = (await (await page.request.get(`${BASE}/api/upload`)).json()).uploads[0].id as string

  await page.reload()
  await page.unroute('**/api/upload/*?offset=*')
  page.on('request', (r) => r.method() === 'PUT' && r.url().includes('/api/upload/') && seen.push(r.url()))
  await expect(page.getByText('.explorer')).toHaveCount(0)
  await chooseFile(page, 'Add to /', src)
  await expect(page).toHaveURL(`${BASE}/view/video.bin`)
  expect(seen).toHaveLength(1)
  expect(seen[0]).toContain(`/api/upload/${id}?offset=${4 * MB}`)
  expect(readFileSync(at('video.bin')).equals(readFileSync(src))).toBe(true)
  expect(existsSync(at('.explorer', 'uploads', `${id}.part`))).toBe(false)
})

test('.explorer is hidden and refused while an upload is unfinished', async ({ page }) => {
  const src = device('half.bin', 8 * MB)
  await page.route('**/api/upload/*?offset=*', (route) =>
    route.request().url().includes(`offset=${4 * MB}`) ? route.abort() : route.continue(),
  )
  await page.goto(`${BASE}/`)
  await chooseFile(page, 'Add to /', src)
  await expect.poll(async () => (await (await page.request.get(`${BASE}/api/upload`)).json()).uploads.length).toBe(1)
  expect(existsSync(at('.explorer', '.gitignore'))).toBe(true)
  const tree = await (await page.request.get(`${BASE}/api/tree?path=`)).json()
  expect(tree.entries.map((e: { name: string }) => e.name)).not.toContain('.explorer')
  const raw = await page.request.get(`${BASE}/raw/.explorer/.gitignore`)
  expect(raw.status()).toBe(403)
  expect((await raw.json()).error).toBe('forbidden_path')
})

test('too many unfinished uploads: discard one, then upload', async ({ page }) => {
  for (let i = 0; i < 10; i++) {
    const r = await page.request.post(`${BASE}/api/upload`, { data: { path: `f${i}.bin`, size: 100 + i } })
    expect(r.status()).toBe(201)
  }
  const src = device('cat2.jpg', 4000, 5)
  await page.goto(`${BASE}/view/photos/`)
  await chooseFile(page, 'Add to photos/', src)
  const dialog = page.getByRole('dialog', { name: 'Too many unfinished uploads' })
  await expect(dialog.getByRole('listitem')).toHaveCount(10)
  await expect(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Discard f3.bin' }).click()
  await expect(dialog.getByRole('listitem')).toHaveCount(9)
  await expect(dialog.getByRole('button', { name: 'Discard f2.bin' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Upload' }).click()
  await expect(page).toHaveURL(`${BASE}/view/photos/cat2.jpg`)
  expect(readFileSync(at('photos', 'cat2.jpg')).equals(readFileSync(src))).toBe(true)
})
