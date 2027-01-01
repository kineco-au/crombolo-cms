/**
 * Story 769: what a merge does to the site's addresses. One taken away is listed first with the
 * file that may still call it, and asked about; the live site answers as merged at once. A route
 * deleted from Main's tree is asked about the same way, and is taken to a workspace.
 */
import {
  expect,
  goOnInNewWorkspace,
  publishNow,
  publishWorkspace,
  scheduling,
  settle,
  signIn,
  test,
  treeRow,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const FILES = '/crombolo/management/api/v1/partial-view'
const SCRIPTS = '/crombolo/management/api/v1/script'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const file = (path: string) => `${FILES}/${encodeURIComponent(path)}`

const code = (address: string, options = '') =>
  `import { ok, route } from '@crombolo/crombolo/routes'

export const one = route('${address}', { POST: () => ok('taken') }${options})
`

test('a merge lists an address taken away, names its caller and asks', async ({ page }) => {
  await signIn(page)
  const word = `r${Math.random().toString(36).slice(2, 7)}`
  const made = async (at: string, data: unknown) => {
    const answer = await page.request.post(at, { data })
    expect(answer.status(), await answer.text()).toBe(201)
  }
  const routes = `/routes/${word}.ts`
  await made(FILES, {
    name: `${word}.ts`,
    parent: { path: '/routes' },
    content: code(`/${word}/old/:id`),
  })
  await made(SCRIPTS, {
    name: `${word}-list.js`,
    parent: null,
    content: `fetch('/${word}/old/' + 1)\n`,
  })
  try {
    const name = `Spring ${word}`
    const opened = await page.request.post(WORKSPACES, { data: { name } })
    const { key } = (await opened.json()) as { key: string }
    const saved = await page.request.put(file(routes), {
      headers: { 'crombolo-workspace': key },
      data: { content: code(`/${word}/new`, ', { csrf: false }') },
    })
    expect(saved.ok(), await saved.text()).toBe(true)

    await page.goto(`/crombolo/section/content/workspaces?workspace=${key}&view=publish`)
    await settle(page)
    const list = page.locator('.route-list')
    await expect(list.locator('li')).toHaveCount(2)
    await expect(list.locator('li').nth(0)).toContainText('Taken away')
    await expect(list.locator('li').nth(0)).toContainText(`/${word}/old/:id`)
    await expect(list.locator('li').nth(0)).toContainText(`${word}-list.js may still call it`)
    await expect(list.locator('li').nth(1)).toContainText('Added')
    await expect(list.locator('li').nth(1)).toContainText('Takes posts from other sites')

    const publish = scheduling(page).getByRole('button', { name: 'Publish', exact: true })
    await expect(publish).toBeDisabled()
    expect((await page.request.post(`/${word}/new`)).status()).toBe(404)
    await scheduling(page)
      .getByRole('checkbox', { name: `Nothing will answer /${word}/old/:id` })
      .check()
    await publishNow(page)
    await expect
      .poll(async () => (await page.request.post(`/${word}/new`)).status(), { timeout: 20_000 })
      .toBe(200)
    // Published, the tab moves on to what it published: let it, before going elsewhere.
    await page.waitForURL(/content\/changes\?change=/)
    await settle(page)

    await page.goto(`/crombolo/section/content/structure/routes?module=${word}.ts`)
    await settle(page)
    const row = page
      .locator('crombolo-routes-tree')
      .locator(treeRow(`${word}.ts`))
      .first()
    await row.hover()
    await row.getByRole('button', { name: `Actions for ${word}.ts` }).click()
    await page.locator('crombolo-routes-tree').getByText('Delete', { exact: true }).click()
    const dialog = page.locator('umb-confirm-modal')
    await expect(dialog).toContainText(`Nothing will answer /${word}/new.`)
    await dialog.getByRole('button', { name: 'Delete' }).click()
    const deleting = await goOnInNewWorkspace(page)
    expect((await page.request.post(`/${word}/new`)).status()).toBe(200)
    await publishWorkspace(page, deleting)
    await expect
      .poll(async () => (await page.request.post(`/${word}/new`)).status(), { timeout: 20_000 })
      .toBe(404)
  } finally {
    await page.request.delete(file(routes))
    await page.request.delete(`${SCRIPTS}/${encodeURIComponent(`/${word}-list.js`)}`)
  }
})
