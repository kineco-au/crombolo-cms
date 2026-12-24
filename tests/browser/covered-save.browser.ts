/**
 * Story 716: the bottom bar of a page a workflow covers, open in Main. An editor's *Save* and
 * *Save and preview* open a menu of *Save as new workspace* and *Save into workspace*, and no
 * publish button shows; an administrator keeps a plain *Save*, which keeps the draft in Main,
 * and *Publish without approval*, with its menu, asks a reason. A page nothing covers keeps
 * Umbraco's bar.
 */
import type { Browser, Page } from '@playwright/test'
import { expect, expectSavedIn, settle, signIn, test, toasts, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'
const SAVE_MENU = 'workspace-action:Crombolo.WorkspaceAction.Document.CoveredSaveMenu'
const PREVIEW_MENU = 'workspace-action:Crombolo.WorkspaceAction.Document.CoveredPreviewMenu'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

async function homeType(page: Page): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return (types.items.find((t) => t.name === 'Home Page') as { id: string }).id
}

/** A page at the root, made before any workflow covers it: its key. */
async function homePage(page: Page, name: string): Promise<string> {
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: await homeType(page) },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

/** A workflow over this page alone, so the rest of the suite saves as before: its alias. */
async function coverPage(page: Page, key: string, name: string): Promise<string> {
  const alias = `cs${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name,
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
        onChange: 'keep',
        stages: [
          {
            alias: 'review',
            name: 'Review',
            approvers: ['admin'],
            required: 'one',
            next: [],
            sendBack: 'editor',
            position: { x: 0, y: 0 },
          },
        ],
      },
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  return alias
}

const uncover = (page: Page, alias: string) =>
  page.request.delete(`${APPROVALS}/workflows/${alias}`, {
    data: { accept: ['workflow-requests-withdrawn'] },
  })

/** Someone in the Editors group, signed in in a session of their own. */
async function editor(browser: Browser, page: Page): Promise<Page> {
  const groups = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<{ id: string; alias: string }>
  }
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const created = await page.request.post(`${API}/user`, {
    data: {
      kind: 'Default',
      email,
      userName: email,
      name: unique('Priya'),
      userGroupIds: [{ id: groups.items.find((g) => g.alias === 'editor')?.id }],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const userKey = created.headers()['umb-generated-resource'] as string
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${userKey}/reset-password`)
  ).json()) as { resetPassword: string }
  const other = await (await browser.newContext()).newPage()
  await signIn(other, { login: email, password: resetPassword })
  return other
}

const titleOf = async (page: Page, key: string, workspace?: string) =>
  (
    (await (
      await page.request.get(`${API}/document/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as { values: Array<{ alias: string; value: unknown }> }
  ).values.find((v) => v.alias === 'title')?.value

const workspaceNamed = async (page: Page, name: string) =>
  (
    (await (await page.request.get(WORKSPACES)).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === name)?.key as string

async function openPage(page: Page, key: string) {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  return title
}

/** The page the preview window frames. */
const previewed = (preview: Page) => preview.frameLocator('iframe').first()

const footer = (page: Page) => page.locator('umb-workspace-footer')
const button = (page: Page, name: string) => footer(page).getByRole('button', { name, exact: true })

test('an editor: Save and Save and preview hold the two choices, no publish button shows, and Save as new workspace leaves them there', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Summer opening hours')
  const key = await homePage(page, name)
  const alias = await coverPage(page, key, 'Hours check')
  try {
    const priya = await editor(browser, page)
    diagnostics.attach(priya)
    const title = await openPage(priya, key)
    await expect(priya.getByTestId(SAVE_MENU)).toBeVisible({ timeout: 30_000 })
    await expect(priya.getByTestId(PREVIEW_MENU)).toBeVisible()
    await expect(button(priya, 'Save and publish')).toHaveCount(0)
    await expect(button(priya, 'Publish without approval')).toHaveCount(0)

    await title.fill('Typed in Main')
    await priya.getByTestId(SAVE_MENU).click()
    await expect(priya.getByRole('menuitem', { name: 'Save as new workspace' })).toBeVisible()
    // They have no workspace to offer yet.
    await expect(priya.getByRole('menuitem', { name: 'Save into workspace' })).toHaveCount(0)
    await priya.getByRole('menuitem', { name: 'Save as new workspace' }).click()

    const dialog = priya.getByRole('dialog', { name: 'New workspace' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    const field = dialog.getByRole('textbox', { name: 'Name' })
    await expect(field).toHaveValue(name)
    await field.fill(`${name} changes`)
    // Story 792: read out as the back office reads its toasts.
    const readOut = priya
      .locator('#umb-sr-announcer')
      .getByText(`Saved in ${name} changes`)
      .waitFor({ state: 'attached', timeout: 30_000 })
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expectSavedIn(priya, `${name} changes`)
    await readOut

    await expect(workspaceSwitch(priya)).toContainText(`${name} changes`, { timeout: 30_000 })
    const workspace = await workspaceNamed(priya, `${name} changes`)
    expect(await titleOf(priya, key, workspace)).toBe('Typed in Main')
    expect(await titleOf(page, key)).toBe('Before')
    // In the workspace the page keeps Umbraco's own bar.
    await expect(button(priya, 'Save')).toBeVisible({ timeout: 30_000 })
    await expect(priya.getByTestId(SAVE_MENU)).toHaveCount(0)

    // A new page beneath the covered one asks the same, from when it opens.
    await priya.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))
    await priya.goto(
      `/crombolo/section/content/workspace/document/create/parent/document/${key}/${await homeType(page)}`,
    )
    await settle(priya)
    await expect(priya.getByTestId(SAVE_MENU)).toBeVisible({ timeout: 30_000 })
    await expect(button(priya, 'Save and publish')).toHaveCount(0)
    await priya.context().close()
  } finally {
    await uncover(page, alias)
  }
})

test('Save into workspace offers the editor’s own; one already changing the page is refused, another takes the save', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Winter opening hours')
  const key = await homePage(page, name)
  const alias = await coverPage(page, key, 'Hours check')
  try {
    const priya = await editor(browser, page)
    diagnostics.attach(priya)
    const SPRING = unique('Spring campaign')
    const HARBOUR = unique('Harbour news')
    const opened = async (workspace: string) =>
      (
        (await (await priya.request.post(WORKSPACES, { data: { name: workspace } })).json()) as {
          key: string
        }
      ).key
    const spring = await opened(SPRING)
    const harbour = await opened(HARBOUR)
    // Spring already changes the page.
    const inSpring = { 'crombolo-workspace': spring }
    const read = await priya.request.get(`${API}/document/${key}`, { headers: inSpring })
    const changed = await priya.request.put(`${API}/document/${key}`, {
      headers: { ...inSpring, 'if-match': read.headers().etag as string },
      data: {
        template: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'In spring' }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(changed.status(), await changed.text()).toBe(200)

    const title = await openPage(priya, key)
    await title.fill('Typed in Main')
    await priya.getByTestId(SAVE_MENU).click()
    await expect(priya.getByRole('menuitem', { name: 'Save into workspace' })).toBeVisible()
    await priya.getByRole('menuitem', { name: 'Save into workspace' }).click()
    const dialog = priya.getByRole('dialog', { name: 'Save into workspace' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    const save = dialog.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeDisabled()
    await dialog.getByRole('radio', { name: new RegExp(SPRING) }).check()
    const alert = dialog.getByRole('alert')
    await expect(alert).toContainText(`${SPRING} already changes this page.`)
    await expect(alert.getByRole('link', { name: 'Open it there' })).toHaveAttribute(
      'target',
      '_blank',
    )
    await expect(save).toBeDisabled()
    await dialog.getByRole('radio', { name: new RegExp(HARBOUR) }).check()
    await expect(dialog.getByRole('alert')).toBeHidden()
    await expect(dialog).toContainText('Yours · 0 changes')
    await save.click()
    await expectSavedIn(priya, HARBOUR)

    await expect(workspaceSwitch(priya)).toContainText(HARBOUR, { timeout: 30_000 })
    expect(await titleOf(priya, key, harbour)).toBe('Typed in Main')
    expect(await titleOf(priya, key, spring)).toBe('In spring')
    expect(await titleOf(page, key)).toBe('Before')
    await priya.context().close()
  } finally {
    await uncover(page, alias)
  }
})

test('Save and preview offers the same two choices, saves into the workspace and opens the preview', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Spring opening hours')
  const key = await homePage(page, name)
  const alias = await coverPage(page, key, 'Hours check')
  try {
    const priya = await editor(browser, page)
    diagnostics.attach(priya)
    const title = await openPage(priya, key)
    await title.fill('Previewed')
    await priya.getByTestId(PREVIEW_MENU).click()
    await expect(priya.getByRole('menuitem', { name: 'Save into workspace' })).toHaveCount(0)
    await priya.getByRole('menuitem', { name: 'Save as new workspace' }).click()
    const dialog = priya.getByRole('dialog', { name: 'New workspace' })
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(name)
    const preview = priya.context().waitForEvent('page', { timeout: 30_000 })
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    // Story 721: the preview is the workspace's draft.
    await expect(previewed(await preview).getByRole('heading', { name: 'Previewed' })).toBeVisible({
      timeout: 30_000,
    })
    await expect(workspaceSwitch(priya)).toContainText(name, { timeout: 30_000 })
    expect(await titleOf(priya, key, await workspaceNamed(priya, name))).toBe('Previewed')
    expect(await titleOf(page, key)).toBe('Before')
    await priya.context().close()
  } finally {
    await uncover(page, alias)
  }
})

test('Save and preview into a chosen workspace opens that workspace’s draft (story 721)', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Autumn opening hours')
  const key = await homePage(page, name)
  const alias = await coverPage(page, key, 'Hours check')
  try {
    const priya = await editor(browser, page)
    diagnostics.attach(priya)
    const HARBOUR = unique('Harbour news')
    const made = await priya.request.post(WORKSPACES, { data: { name: HARBOUR } })
    expect(made.ok()).toBe(true)
    const title = await openPage(priya, key)
    await title.fill('Previewed there')
    await priya.getByTestId(PREVIEW_MENU).click()
    await priya.getByRole('menuitem', { name: 'Save into workspace' }).click()
    const dialog = priya.getByRole('dialog', { name: 'Save into workspace' })
    await dialog.getByRole('radio', { name: new RegExp(HARBOUR) }).check()
    const preview = priya.context().waitForEvent('page', { timeout: 30_000 })
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    const framed = previewed(await preview)
    await expect(framed.getByRole('heading', { name: 'Previewed there' })).toBeVisible({
      timeout: 30_000,
    })
    await expect(workspaceSwitch(priya)).toContainText(HARBOUR, { timeout: 30_000 })
    expect(await titleOf(page, key)).toBe('Before')
    await priya.context().close()
  } finally {
    await uncover(page, alias)
  }
})

test('an administrator keeps a plain Save, which keeps the draft in Main; Publish without approval asks a reason', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  // A page nothing covers keeps Umbraco's bar.
  const plain = await homePage(page, unique('Opening times'))
  await openPage(page, plain)
  await expect(button(page, 'Save and publish')).toBeVisible({ timeout: 30_000 })
  await expect(button(page, 'Publish without approval')).toHaveCount(0)
  await expect(page.getByTestId(SAVE_MENU)).toHaveCount(0)

  const name = unique('Autumn opening hours')
  const key = await homePage(page, name)
  const alias = await coverPage(page, key, 'Hours check')
  try {
    const title = await openPage(page, key)
    await expect(button(page, 'Publish without approval')).toBeVisible({ timeout: 30_000 })
    await expect(button(page, 'Save and publish')).toHaveCount(0)
    await expect(page.getByTestId(SAVE_MENU)).toHaveCount(0)
    await expect(button(page, 'Save and preview')).toBeVisible()
    // Its menu: what Save and publish's held.
    await footer(page)
      .locator('crombolo-covered-action')
      .filter({ hasText: 'Publish without approval' })
      .locator('umb-workspace-action-menu uui-button')
      .click()
    for (const item of ['Schedule publish', 'Publish with descendants', 'Unpublish'])
      await expect(page.getByRole('menuitem', { name: item })).toBeVisible()
    await page.keyboard.press('Escape')

    await title.fill('Draft in Main')
    await button(page, 'Save').click()
    // Story 792: a plain save says what it did.
    await expect(toasts(page).filter({ hasText: 'Document saved' })).toBeVisible({
      timeout: 30_000,
    })
    await expect(toasts(page).filter({ hasText: 'Saved in' })).toHaveCount(0)
    await expect.poll(() => titleOf(page, key), { timeout: 30_000 }).toBe('Draft in Main')
    await expect(page.getByRole('dialog', { name: 'New workspace' })).toHaveCount(0)
    const state = async () =>
      (
        (await (await page.request.get(`${API}/document/${key}`)).json()) as {
          variants: Array<{ state: string }>
        }
      ).variants[0]?.state
    expect(await state()).not.toBe('Published')

    await title.fill('Published without approval')
    await button(page, 'Publish without approval').click()
    const dialog = page.getByRole('dialog', { name: 'Publish without approval' })
    const go = dialog.getByRole('button', { name: 'Publish without approval' })
    await expect(go).toBeDisabled({ timeout: 30_000 })
    await dialog.getByRole('textbox', { name: 'Reason' }).fill('Storm closure')
    await go.click()
    await expect.poll(state, { timeout: 30_000 }).toBe('Published')
    expect(await titleOf(page, key)).toBe('Published without approval')
  } finally {
    await uncover(page, alias)
  }
})
