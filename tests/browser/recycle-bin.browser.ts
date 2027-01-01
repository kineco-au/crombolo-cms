/**
 * Story 1154: the recycle bin as a list. A page with one below is deleted, found by name, read, put
 * back from its own screen and published; another is deleted for good, and the bin is emptied.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  inMain,
  modalButton,
  openAction,
  scheduling,
  settle,
  signIn,
  test,
  toasts,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const BIN = '/crombolo/section/content/workspace/document-recycle-bin-root'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

type Headers = Record<string, string>

async function make(page: Page, name: string, parent: string | null = null) {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const id = types.items.find((t) => t.name === 'Home Page')?.id
  return inMain(page, async (headers: Headers) => {
    const response = await page.request.post(`${API}/document`, {
      headers,
      data: {
        documentType: { id },
        template: null,
        parent: parent ? { id: parent } : null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(response.status(), await response.text()).toBe(201)
    return response.headers()['umb-generated-resource'] as string
  })
}

const bin = (page: Page, key: string) =>
  inMain(page, async (headers: Headers) => {
    const binned = await page.request.put(`${API}/document/${key}/move-to-recycle-bin`, {
      headers,
      data: {},
    })
    expect(binned.ok(), await binned.text()).toBe(true)
  })

const list = (page: Page) => page.locator('crombolo-recycle-bin-list')
const facts = (page: Page) => page.getByRole('region', { name: 'In the recycle bin' })
const bar = (page: Page, name: string) =>
  page.locator('umb-workspace-footer').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.locator('uui-modal-dialog').last()

async function openBin(page: Page) {
  await page.goto(BIN)
  await settle(page)
  await expect(list(page)).toBeVisible({ timeout: 30_000 })
}

test('a deleted page is found in the list, restored where it was and published', async ({
  page,
}) => {
  await signIn(page)
  const [HOME, RIGGING, ROPES] = [unique('Home'), unique('Rigging'), unique('Ropes')]
  const home = await make(page, HOME)
  const rigging = await make(page, RIGGING, home)
  await make(page, ROPES, rigging)
  await bin(page, rigging)

  // The tree holds the one entry, which opens the list and doesn't open out.
  await page.goto('/crombolo/section/content')
  await settle(page)
  const entry = page.locator('uui-menu-item[label="Recycle bin"]').filter({ visible: true })
  await expect(entry).toHaveCount(1)
  await expect(entry.locator('#caret-button')).toHaveCount(0)
  await entry.getByRole('link', { name: 'Recycle bin' }).click()

  await list(page).getByRole('searchbox', { name: 'Find by name' }).fill(RIGGING.toUpperCase())
  const row = list(page).getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`Page · ${HOME} · with 1 below`)
  await page.screenshot({ path: 'output/recycle-bin.png' })

  await row.getByRole('link', { name: RIGGING }).click()
  await expect(facts(page)).toContainText(HOME, { timeout: 30_000 })
  await expect(facts(page).getByRole('link', { name: 'See the change' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Deleted with it' })).toContainText(ROPES)
  await page.screenshot({ path: 'output/recycle-bin-item.png' })
  for (const name of ['Save', 'Publish', 'Edit in workspace'])
    await expect(bar(page, name)).toHaveCount(0)

  await page.getByRole('link', { name: `Open ${ROPES}` }).click()
  await expect(facts(page)).toContainText('Deleted with', { timeout: 30_000 })
  await expect(bar(page, 'Restore')).toHaveCount(0)
  await facts(page).getByRole('link', { name: RIGGING }).click()

  await bar(page, 'Restore').click()
  await expect(dialog(page)).toContainText('Unpublished, with 1 below')
  await expect(dialog(page).getByRole('radio', { name: `${HOME}, where it was` })).toBeChecked()
  await page.screenshot({ path: 'output/recycle-bin-restore.png' })
  await dialog(page).getByRole('button', { name: 'Restore', exact: true }).click()
  const said = toasts(page).filter({ hasText: `Restored to ${HOME}` })
  await expect(said.getByRole('link', { name: 'See the change' })).toBeVisible()
  await expect(facts(page)).toHaveCount(0)
  await expect(page.locator('crombolo-edit-in-workspace')).toBeVisible()

  await bar(page, 'Publish…').click()
  await expect(page.getByRole('region', { name: 'What it changes' })).toContainText(
    'Brought back',
    { timeout: 30_000 },
  )
  await scheduling(page).getByRole('button', { name: 'Publish', exact: true }).click()
  await expect
    .poll(
      async () => {
        const live = (await (await page.request.get(`${API}/document/${rigging}`)).json()) as {
          isTrashed: boolean
          variants: Array<{ state: string }>
        }
        return [live.isTrashed, live.variants[0]?.state]
      },
      { timeout: 30_000 },
    )
    .toEqual([false, 'Published'])
})

test('a deleted page is restored to another place where its own is gone', async ({ page }) => {
  await signIn(page)
  const [OLD, SAILS] = [unique('Old'), unique('Sails')]
  const old = await make(page, OLD)
  const sails = await make(page, SAILS, old)
  await bin(page, sails)
  await bin(page, old)

  await openBin(page)
  await expect(list(page).getByRole('listitem').filter({ hasText: SAILS })).toContainText(
    'Its place is gone',
  )
  await list(page).getByRole('link', { name: SAILS }).click()
  await bar(page, 'Restore').click({ timeout: 30_000 })
  await expect(dialog(page)).toContainText('Name another place.')
  const restore = dialog(page).getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toBeDisabled()
  await dialog(page).getByRole('button', { name: 'Place: Choose' }).click()
  const picker = page.locator('uui-modal-sidebar').last()
  await picker.getByRole('button', { name: 'Content', exact: true }).click()
  await picker
    .getByRole('button', { name: /Choose|Submit|Select/ })
    .last()
    .click()
  await expect(dialog(page).getByRole('button', { name: 'Place: Top level' })).toBeVisible()
  await expect(dialog(page)).toContainText('Everyone')
  await restore.click()
  await expect(toasts(page).filter({ hasText: 'Restored to the top level' })).toBeVisible()
})

test('a page is deleted from its screen, and the bin emptied from its list', async ({ page }) => {
  await signIn(page)
  const [ONE, BELOW, TWO] = [unique('One'), unique('Below'), unique('Two')]
  const one = await make(page, ONE)
  await make(page, BELOW, one)
  const two = await make(page, TWO)
  await bin(page, one)
  await bin(page, two)

  await openBin(page)
  await list(page).getByRole('link', { name: ONE }).click()
  await bar(page, 'Delete').click({ timeout: 30_000 })
  await expect(dialog(page)).toContainText(`Delete ${ONE}?`)
  await expect(dialog(page)).toContainText(BELOW)
  await page.screenshot({ path: 'output/recycle-bin-delete.png' })
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(list(page)).toBeVisible({ timeout: 30_000 })
  await expect(list(page).getByRole('link', { name: TWO })).toBeVisible()
  await expect(list(page).getByRole('link', { name: ONE })).toHaveCount(0)
  expect((await page.request.get(`${API}/document/${one}`)).status()).toBe(404)

  await list(page).getByRole('button', { name: 'Empty' }).click()
  await expect(dialog(page)).toContainText('Empty the recycle bin?')
  const { total } = await (
    await page.request.get('/crombolo/crombolo/api/recycle-bin/content')
  ).json()
  await expect(dialog(page).getByRole('listitem')).toHaveText([`Pages ${total}`])
  await dialog(page).getByRole('button', { name: 'Empty', exact: true }).click()
  await expect(list(page)).toContainText('Your recycle bin is empty', { timeout: 30_000 })
  await page.screenshot({ path: 'output/recycle-bin-empty.png' })
})

test('Media and the Library have theirs, a Library folder with what it held', async ({ page }) => {
  await signIn(page)
  const SHELF = unique('Shelf')
  const shelf = crypto.randomUUID()
  // The Library's folders are the site's, and are changed in Main.
  const made = await page.request.post(`${API}/element/folder`, {
    data: { id: shelf, name: SHELF, parent: null },
  })
  expect(made.status(), await made.text()).toBe(201)
  const gone = await page.request.put(`${API}/element/folder/${shelf}/move-to-recycle-bin`, {
    data: {},
  })
  expect(gone.ok(), await gone.text()).toBe(true)
  await page.goto('/crombolo/section/content/media/workspace/media-recycle-bin-root')
  await settle(page)
  await expect(list(page)).toContainText('Recycle bin', { timeout: 30_000 })
  await page.goto('/crombolo/section/content/library/workspace/element-recycle-bin-root')
  await settle(page)
  await list(page).getByRole('link', { name: SHELF }).click()
  await expect(facts(page)).toContainText('Top level', { timeout: 30_000 })
  await bar(page, 'Restore').click()
  await dialog(page).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(toasts(page).filter({ hasText: 'Restored to the top level' })).toBeVisible()
})

test('a Library folder is deleted in one step, unless something uses an item in it (story 1273)', async ({
  page,
  diagnostics,
}) => {
  // The refusal this asks for.
  diagnostics.allowed.push('409 (Conflict)', '409 PUT', "This folder can't be deleted")
  await signIn(page)
  const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'
  const [SHELF, KEPT, USER] = [unique('Shelf'), unique('Kept'), unique('User')]
  const shelf = crypto.randomUUID()
  const made = await page.request.post(`${API}/element/folder`, {
    data: { id: shelf, name: SHELF, parent: null },
  })
  expect(made.status(), await made.text()).toBe(201)
  const text = (name: string, body: string) => ({
    template: null,
    values: [{ alias: 'body', culture: null, segment: null, value: body }],
    variants: [{ culture: null, segment: null, name }],
  })
  const quote = (name: string, body: string, parent: string | null) =>
    inMain(page, async (headers: Headers) => {
      const answer = await page.request.post(`${API}/element`, {
        headers,
        data: {
          documentType: { id: QUOTE },
          parent: parent ? { id: parent } : null,
          ...text(name, body),
        },
      })
      expect(answer.status(), await answer.text()).toBe(201)
      return answer.headers()['umb-generated-resource'] as string
    })
  const kept = await quote(KEPT, 'Measure twice', shelf)
  const user = await quote(USER, kept, null)
  const trash = async () => {
    await page.goto('/crombolo/section/content/library')
    await settle(page)
    await openAction(page, SHELF, 'Trash', 'ElementFolder')
    await modalButton(page, 'Trash').click()
  }
  const binned = async () => {
    const answer = await page.request.get(`${API}/element/${kept}`)
    return ((await answer.json()) as { isTrashed: boolean }).isTrashed
  }

  await trash()
  await expect(
    toasts(page).filter({
      hasText: `This folder can't be deleted, as "${KEPT}" in it is used by "${USER}".`,
    }),
  ).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: 'output/library-folder-in-use.png' })
  expect(await binned()).toBe(false)

  await inMain(page, async (headers: Headers) => {
    const changed = await page.request.put(`${API}/element/${user}`, {
      headers,
      data: text(USER, 'Cut once'),
    })
    expect(changed.ok(), await changed.text()).toBe(true)
  })
  await trash()
  await expect.poll(binned, { timeout: 30_000 }).toBe(true)
  await page.goto('/crombolo/section/content/library/workspace/element-recycle-bin-root')
  await settle(page)
  await expect(list(page).getByRole('link', { name: SHELF })).toBeVisible({ timeout: 30_000 })
})
