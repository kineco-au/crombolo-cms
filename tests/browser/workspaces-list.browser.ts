/**
 * Story 762: the Workspaces list turns to the workspace opened by its address, Back or
 * Forward, and stays where it is while its pages, search or filter are used.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

const listOf = (page: Page) => page.locator('umb-section-sidebar crombolo-workspaces-list')
const markedIn = (page: Page) => listOf(page).locator('.row[aria-current="true"] .label')
const openByAddress = (page: Page, key: string) =>
  page.goto(`/crombolo/section/content/workspaces?workspace=${key}`)

async function make(page: Page, name: string): Promise<string> {
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.status()).toBe(201)
  return ((await made.json()) as { key: string }).key
}

/** The names of our workspaces in the order the list draws them, read page by page. */
async function drawnNames(page: Page): Promise<string[]> {
  const names: string[] = []
  const next = listOf(page).getByRole('button', { name: 'Next page' })
  for (;;) {
    names.push(...(await listOf(page).locator('.row .label').allTextContents()))
    if (!(await next.isVisible()) || (await next.isDisabled())) return names
    await next.click()
  }
}

test('the list is at the workspace that is opened, and stays there while it is used', async ({
  page,
  browser,
  diagnostics,
}) => {
  await signIn(page)
  const PREFIX = unique('Listed')
  const keys = new Map<string, string>()
  for (let i = 0; i < 22; i++) {
    const name = `${PREFIX} ${String(i).padStart(2, '0')}`
    keys.set(name, await make(page, name))
  }

  // Someone else's, which Mine does not hold.
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const groups = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<{ id: string; alias: string }>
  }
  const created = await page.request.post(`${API}/user`, {
    data: {
      kind: 'Default',
      email,
      userName: email,
      name: unique('Priya'),
      userGroupIds: [{ id: groups.items.find((g) => g.alias === 'editor')?.id as string }],
    },
  })
  expect(created.status()).toBe(201)
  const user = created.headers()['umb-generated-resource'] as string
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${user}/reset-password`)
  ).json()) as { resetPassword: string }
  const context = await browser.newContext()
  const priya = await context.newPage()
  diagnostics.attach(priya)
  await signIn(priya, { login: email, password: resetPassword })
  const OTHERS = unique('Elsewhere')
  const othersKey = await make(priya, OTHERS)
  await context.close()

  const list = listOf(page)
  const find = list.getByRole('searchbox', { name: 'Find a workspace by name' })
  const filter = (name: string) => list.getByRole('button', { name, exact: true })
  const range = list.locator('.pager span')

  await openByAddress(page, 'main')
  await expect(filter('Mine')).toHaveAttribute('aria-pressed', 'true')
  const names = await drawnNames(page)
  const last = names.filter((name) => keys.has(name)).at(-1) as string
  const first = names.find((name) => keys.has(name)) as string
  expect(names.indexOf(last)).toBeGreaterThanOrEqual(20)

  // By its address: its page of the list, with it marked.
  await openByAddress(page, keys.get(last) as string)
  await expect(markedIn(page)).toHaveText(last)
  await expect(range).not.toHaveText(/^1–/)

  // The list used: the workspace stays open, and the list where it was put.
  const address = page.url()
  await list.getByRole('button', { name: 'Previous page' }).click()
  await expect(markedIn(page)).toHaveCount(0)
  await find.fill(first)
  await expect(list.locator('.row .label')).toHaveText([first])
  await filter('All').click()
  await filter('Mine').click()
  await expect(list.locator('.row .label')).toHaveText([first])
  expect(page.url()).toBe(address)

  // Back to one the search hides clears it; on to one it shows keeps it.
  await list.locator('.row .pick', { hasText: first }).click()
  await expect(markedIn(page)).toHaveText(first)
  await expect(find).toHaveValue(first)
  await page.goBack()
  await expect(markedIn(page)).toHaveText(last)
  await expect(find).toHaveValue('')
  await find.fill(first)
  await expect(markedIn(page)).toHaveCount(0)
  await page.goForward()
  await expect(markedIn(page)).toHaveText(first)
  await expect(find).toHaveValue(first)

  // Someone else's turns the list to All for this visit; Mine is back on the next.
  await openByAddress(page, othersKey)
  await expect(markedIn(page)).toHaveText(OTHERS)
  await expect(filter('All')).toHaveAttribute('aria-pressed', 'true')
  await openByAddress(page, 'main')
  await expect(filter('Mine')).toHaveAttribute('aria-pressed', 'true')

  for (const key of [...keys.values(), othersKey])
    expect((await page.request.delete(`${WORKSPACES}/${key}`)).ok()).toBe(true)
})
