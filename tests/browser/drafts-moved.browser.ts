/** Stories 1121, 1122: someone whose drafts in Main were moved is told once, and opens the workspace from there. */
import { expect, settle, signIn, test } from './fixtures.ts'

const MOVED = '**/crombolo/api/workspaces/moved'

test('says where the drafts are, opens the workspace, and is not said again', async ({ page }) => {
  await signIn(page)
  const name = `Priya's drafts ${Math.random().toString(36).slice(2, 7)}`
  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  const { key } = (await opened.json()) as { key: string }
  let told = false
  await page.route(MOVED, (route) => {
    if (route.request().method() === 'POST') {
      told = true
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({
      json: told
        ? { workspaces: [], scheduled: 0 }
        : { workspaces: [{ key, name, items: 7, pages: 7 }], scheduled: 3 },
    })
  })
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Your drafts have moved' })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toContainText('Workspace · 7 pages')
  await dialog.getByRole('button', { name: `Open ${name}` }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`workspace=${key}`))
  expect(told).toBe(true)
  await page.reload()
  await settle(page)
  await expect(dialog).toBeHidden()
})

test('shows the changes made of the times their pages had', async ({ page }) => {
  await signIn(page)
  await page.route(MOVED, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 204 })
      : route.fulfill({ json: { workspaces: [], scheduled: 3 } }),
  )
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Your scheduled pages have moved' })
  await expect(dialog).toContainText('3 scheduled changes', { timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Show 3 scheduled changes' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/changes/)
})
