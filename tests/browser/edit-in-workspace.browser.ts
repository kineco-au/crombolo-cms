/**
 * Story 1114: what a workspace can hold opens read only in Main. *Edit in workspace* takes a page to
 * a new workspace, where it is changed and Main keeps it; a move from the tree asks where first.
 */
import type { Page } from '@playwright/test'
import {
  editInNewWorkspace,
  editInWorkspace,
  expect,
  expectSavedIn,
  publishNow,
  saveInWorkspace,
  settle,
  showInTree,
  signIn,
  test,
  workspaceSwitch,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const NOISE = ['provideAt is not a function', 'Tree context is not set']

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

async function livePage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const live = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(live.status()).toBeLessThan(300)
  return key
}

interface Read {
  values: Array<{ alias: string; value: unknown }>
  variants: Array<{ state: string }>
}

const read = async (page: Page, key: string, workspace?: string) =>
  (await (
    await page.request.get(`${API}/document/${key}`, {
      headers: workspace ? { 'crombolo-workspace': workspace } : {},
    })
  ).json()) as Read

const titleOf = (document: Read) => document.values.find((v) => v.alias === 'title')?.value

const workspaceNamed = async (page: Page, name: string) =>
  (
    (await (await page.request.get(WORKSPACES)).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === name)?.key

test('a page live in Main is read only there, and is changed in a workspace named after it', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const name = unique('Opening hours')
  const key = await livePage(page, name)
  const address = `/crombolo/section/content/workspace/document/edit/${key}`
  await page.goto(address)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toHaveValue('Before', { timeout: 30_000 })
  await expect(title).toHaveAttribute('readonly', '')
  await expect(editInWorkspace(page)).toBeVisible()
  const footer = page.locator('umb-workspace-footer')
  for (const gone of ['Save', 'Save and preview', 'Save and publish', 'Publish'])
    await expect(footer.getByRole('button', { name: gone, exact: true })).toHaveCount(0)

  // From the keyboard: opened, and *New workspace* reached.
  await editInWorkspace(page).focus()
  await page.keyboard.press('Enter')
  await expect(
    page.locator('crombolo-edit-in-workspace').getByRole('menuitem', { name: 'New workspace' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')

  await editInNewWorkspace(page)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  expect(new URL(page.url()).pathname).toContain(address)
  await expect(title).not.toHaveAttribute('readonly', '', { timeout: 30_000 })
  await title.fill('After')
  await saveInWorkspace(page).click()
  await expect
    .poll(async () => titleOf(await read(page, key, await workspaceNamed(page, name))), {
      timeout: 30_000,
    })
    .toBe('After')

  const main = await read(page, key)
  expect(titleOf(main)).toBe('Before')
  expect(main.variants[0]?.state).toBe('Published')

  // Story 1125: five presses beside the change itself, these two after *Edit in workspace*, *New workspace* and *Save*.
  await (await expectSavedIn(page, name)).getByRole('button', { name: 'Publish…' }).click()
  await publishNow(page)
  await expect.poll(async () => titleOf(await read(page, key)), { timeout: 30_000 }).toBe('After')
})

test('deleting from Main’s tree asks where, Cancel leaves it, and a workspace takes it', async ({
  page,
  diagnostics,
}) => {
  // The client logs an action of its own that was cancelled.
  diagnostics.allowed.push(...NOISE, 'UmbCancelError')
  await signIn(page)
  const name = unique('Old notice')
  const key = await livePage(page, name)
  const trash = async () => {
    await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
    await settle(page)
    await showInTree(page, name)
    const row = page.locator('umb-section-sidebar').getByRole('link', { name, exact: true })
    await row.hover()
    await page
      .getByRole('button', { name: `View actions for '${name}'` })
      .filter({ visible: true })
      .first()
      .click()
    await page
      .locator(
        'uui-menu-item[data-mark="entity-action:Umb.EntityAction.Document.RecycleBin.Trash"]',
      )
      .filter({ visible: true })
      .click()
    await page.locator('uui-modal-dialog').last().getByRole('button', { name: /Trash/ }).click()
    const asked = page.locator('dialog.crombolo-main-ask-dialog')
    await expect(asked.getByRole('heading', { name: 'Edit in workspace' })).toBeVisible()
    return asked
  }
  await (await trash()).getByRole('button', { name: 'Cancel' }).click()
  expect((await read(page, key)).variants[0]?.state).toBe('Published')

  await (await trash()).getByRole('menuitem', { name: 'New workspace' }).click()
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  expect((await read(page, key)).variants[0]?.state).toBe('Published')
  expect(await workspaceNamed(page, name)).toBeDefined()
})
