/**
 * Story 1114: what a workspace can hold opens read only in Main. *Edit in workspace* takes a page to
 * a new workspace, where it is changed and Main keeps it; a move from the tree asks where first.
 * Story 1349: in one click, with the workspaces there are beneath the arrow beside it, and a new
 * one is renamed beside its name.
 */
import type { Browser, Page } from '@playwright/test'
import {
  chooseWorkspaceArrow,
  type Diagnostics,
  editInNewWorkspace,
  editInWorkspace,
  expect,
  expectSavedIn,
  publishNow,
  saveInWorkspace,
  settle,
  showInTree,
  signIn,
  someoneIn,
  test,
  workInMain,
  workspaceControl,
  workspaceSwitch,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const NOISE = ['provideAt is not a function', 'Tree context is not set']

const SHOTS = process.env.CROMBOLO_BROWSER_SHOTS
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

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

/** An administrator of their own, in no workspace yet, in a browser of their own. */
async function someoneNew(page: Page, browser: Browser, diagnostics: Diagnostics) {
  await signIn(page)
  const who = await someoneIn(page, 'admin', 'Ana Silva')
  const theirs = await (await browser.newContext()).newPage()
  diagnostics.attach(theirs)
  await signIn(theirs, who)
  return theirs
}

const workspacesOf = async (page: Page) =>
  (
    (await (await page.request.get(`${WORKSPACES}?all=true`)).json()) as {
      items: Array<{ key: string; name: string; mine?: boolean }>
    }
  ).items.filter((w) => w.mine)

/** Each screen is left first, as one still open asks for the workspace that is deleted. */
async function leave(ana: Page, ...others: Page[]) {
  for (const screen of [ana, ...others]) await screen.goto('about:blank')
  for (const { key } of await workspacesOf(ana)) await ana.request.delete(`${WORKSPACES}/${key}`)
  await ana.context().close()
}

test('one click makes a workspace, also pressed twice; the arrow has those there are, the item’s own first', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  const name = unique('Summer offer')
  const ana = await someoneNew(page, browser, diagnostics)
  const key = await livePage(page, name)
  const address = `/crombolo/section/content/workspace/document/edit/${key}`
  await ana.goto(address)
  await settle(ana)
  await expect(editInWorkspace(ana)).toBeEnabled({ timeout: 30_000 })
  await expect(chooseWorkspaceArrow(ana)).toHaveCount(0)

  await editInWorkspace(ana).dblclick()
  await expect(workspaceSwitch(ana)).toContainText(name, { timeout: 30_000 })
  await expect(workspaceControl(ana, 'Delete this workspace')).toBeEnabled()
  const title = ana.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).not.toHaveAttribute('readonly', '', { timeout: 30_000 })
  expect((await workspacesOf(ana)).map((w) => w.name)).toEqual([name])
  await title.fill('After')
  await saveInWorkspace(ana).click()
  await expect(ana.locator('crombolo-workspace-controls .count')).toHaveText('1 change', {
    timeout: 30_000,
  })

  const prices = await ana.request.post(WORKSPACES, { data: { name: unique('Menu prices') } })
  const unchanged = (await prices.json()) as { key: string; name: string }
  await workInMain(ana)
  await ana.goto(address)
  await settle(ana)
  await expect(chooseWorkspaceArrow(ana)).toBeVisible({ timeout: 30_000 })
  // With the keyboard alone.
  await chooseWorkspaceArrow(ana).focus()
  await ana.keyboard.press('Enter')
  const items = ana.locator('crombolo-edit-in-workspace uui-menu-item')
  await expect(items).toHaveCount(3)
  expect(await items.evaluateAll((all) => all.map((one) => one.getAttribute('label')))).toEqual([
    'New workspace',
    `${name}, Edited · You`,
    unchanged.name,
  ])
  await expect(
    ana.locator('crombolo-edit-in-workspace').getByText('Existing workspace', { exact: true }),
  ).toBeVisible()
  await shot(ana, 'menu')
  const changing = items.nth(1).locator(':focus')
  for (let tabs = 0; tabs < 6 && (await changing.count()) === 0; tabs++)
    await ana.keyboard.press('Tab')
  await expect(changing).toHaveCount(1)
  await ana.keyboard.press('Enter')
  await expect(workspaceSwitch(ana)).toContainText(name, { timeout: 30_000 })
  await expect(title).toHaveValue('After', { timeout: 30_000 })

  // The button goes on making a new one, whatever changes the page already.
  await workInMain(ana)
  await ana.goto(address)
  await settle(ana)
  await editInWorkspace(ana).click()
  await expect(workspaceSwitch(ana)).toContainText(`${name} 2`, { timeout: 30_000 })
  await leave(ana)
})

test('its owner renames a workspace beside its name, and a name that is taken is refused there', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    ...NOISE,
    'status of 400',
    '400 PATCH /crombolo/crombolo/api/workspaces/',
  )
  const name = unique('Winter offer')
  const ana = await someoneNew(page, browser, diagnostics)
  const key = await livePage(page, name)
  const taken = unique('Spring campaign')
  expect((await ana.request.post(WORKSPACES, { data: { name: taken } })).status()).toBe(201)
  await ana.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(ana)
  await expect(workspaceControl(ana, 'Rename this workspace')).toHaveCount(0)
  await editInWorkspace(ana).click()
  await expect(workspaceSwitch(ana)).toContainText(name, { timeout: 30_000 })
  // The editor puts the focus in the page's name once it is there.
  await expect(ana.locator('input:focus')).toHaveValue(name, { timeout: 30_000 })
  await shot(ana, 'new')
  const pencil = workspaceControl(ana, 'Rename this workspace')
  const field = ana.getByRole('textbox', { name: 'Name of this workspace' })
  await pencil.focus()
  await ana.keyboard.press('Enter')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(name)
  await shot(ana, 'rename')
  await ana.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(pencil).toBeFocused()

  await ana.keyboard.press('Enter')
  const refused = ana.locator('crombolo-workspace-controls').getByRole('alert')
  await field.fill(taken)
  await ana.keyboard.press('Enter')
  await expect(refused).toContainText(taken)
  await expect(refused).toContainText('choose another name.')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toHaveAccessibleDescription(/choose another name/)
  await shot(ana, 'refused')
  await field.fill('')
  await workspaceControl(ana, 'Rename').click()
  await expect(refused).toContainText('needs a name')

  const renamed = unique('Summer menu launch')
  await field.fill(renamed)
  await ana.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(workspaceSwitch(ana)).toContainText(renamed)
  await expect(pencil).toBeFocused()
  await ana.goto('/crombolo/section/content/workspaces')
  await settle(ana)
  await expect(
    ana.locator('umb-section-sidebar crombolo-workspaces-list').getByText(renamed),
  ).toBeVisible({ timeout: 30_000 })
  await expect(ana.locator('crombolo-workspaces-page input.title')).toHaveValue(renamed)

  // Somebody it is shared with works in it, and has no Rename.
  const workspace = (await workspacesOf(ana)).find((w) => w.name === renamed)?.key
  const me = (await (await page.request.get(`${API}/user/current`)).json()) as { id: string }
  const shared = await ana.request.post(`${WORKSPACES}/${workspace}/members`, {
    data: { userKey: me.id },
  })
  expect(shared.ok(), await shared.text()).toBe(true)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await chooseWorkspaceArrow(page).click()
  await page.locator(`crombolo-edit-in-workspace uui-menu-item[label="${renamed}"]`).click()
  await expect(workspaceSwitch(page)).toContainText(renamed, { timeout: 30_000 })
  await expect(workspaceControl(page, 'Delete this workspace')).toBeVisible()
  await expect(workspaceControl(page, 'Rename this workspace')).toHaveCount(0)
  await leave(ana, page)
})
