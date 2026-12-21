import { test, expect } from '@playwright/test'
import { AUTH_PASSWORD } from '../auth-password'

test('logged-out deep link goes to login, then back to the file', async ({ page }) => {
  await page.goto('/view/README.md')
  await expect(page).toHaveURL(/\/login\?next=%2Fview%2FREADME\.md$/)
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/view\/README\.md$/)
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(page.locator('.login-card')).toHaveCount(0)
})

test('wrong password shows an error, clears and focuses the field', async ({ page }) => {
  await page.goto('/login')
  const field = page.getByLabel('Password', { exact: true })
  await field.fill('definitely-wrong')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByText('Wrong password')).toBeVisible()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(page).toHaveURL(/\/login$/)
})

test('the session cookie is HttpOnly and SameSite=Strict', async ({ page, context }) => {
  await page.goto('/login')
  await page.getByLabel('Password', { exact: true }).fill(AUTH_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/$/)
  const cookies = await context.cookies()
  const c = cookies.find((x) => x.name === 'explorer_session')
  expect(c).toBeTruthy()
  expect(c!.httpOnly).toBe(true)
  expect(c!.sameSite).toBe('Strict')
})

test('API and /raw/ answer 401 without a session', async ({ request }) => {
  for (const path of ['/raw/README.md', '/api/tree?path=', '/api/nope']) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(401)
    expect((await res.json()).error).toBe('unauthorized')
  }
})

test('the SPA shell is public', async ({ request }) => {
  const res = await request.get('/view/README.md')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toContain('text/html')
})
