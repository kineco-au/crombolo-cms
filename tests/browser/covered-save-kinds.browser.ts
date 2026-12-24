/**
 * Story 720: the bottom bar of media, a Library item, and the types, code and settings a workflow
 * covers by kind, open in Main. *Save* is story 716's menu of *Save as new workspace* and *Save
 * into workspace*; an administrator also has *Save without approval* where a save is live, or a
 * plain *Save* keeping a Library item's draft in Main, with *Publish without approval*. Each
 * workflow is taken away after, for the rest of the suite.
 */
import type { Browser, Page } from '@playwright/test'
import { expect, expectSavedIn, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'
const SEO = '/crombolo/crombolo/api/seo/settings'
const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'
const PAGE_TYPE = 'bf568bcf-9e04-4ef2-ba37-e582717178e3'
const menuOf = (name: string) => `workspace-action:Crombolo.WorkspaceAction.${name}.CoveredSaveMenu`
const splitOf = (name: string) => `workspace-action:Crombolo.WorkspaceAction.${name}.CoveredSave`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

/** A workflow naming these kinds, so every item of them is covered in Main: its alias. */
async function coverKinds(page: Page, kinds: string[]): Promise<string> {
  const alias = `kinds${Math.random().toString(36).slice(2, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Brand check',
        appliesTo: { branches: [], contentTypes: [], kinds },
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

const made = async (answer: Awaited<ReturnType<Page['request']['post']>>) => {
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.headers()['umb-generated-resource'] as string
}

const nameOf = async (page: Page, path: string, workspace?: string) =>
  (
    (await (
      await page.request.get(`${API}/${path}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as { name?: string; variants?: Array<{ name: string }> }
  ).variants?.[0]?.name

const workspaceNamed = async (page: Page, name: string) =>
  (
    (await (await page.request.get(WORKSPACES)).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === name)?.key as string

const footer = (page: Page) => page.locator('umb-workspace-footer')
const button = (page: Page, name: string) => footer(page).getByRole('button', { name, exact: true })
const nameField = (page: Page) => page.locator('#name-input input')

const typeNameField = (page: Page) => page.getByRole('textbox', { name: 'Enter a name...' })

async function open(page: Page, url: string, field = nameField) {
  await page.goto(url)
  await settle(page)
  await expect(field(page)).toBeVisible({ timeout: 30_000 })
}

test('media: an editor’s Save holds the two saves; an administrator’s holds Save without approval, never a plain Save', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Harbour logos')
  const key = await made(
    await page.request.post(`${API}/media`, {
      data: {
        mediaType: { id: FOLDER },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      },
    }),
  )
  const url = `/crombolo/section/content/media/workspace/media/edit/${key}`
  // Nothing covers it yet: Umbraco's Save.
  await open(page, url)
  await expect(page.getByTestId('workspace-action:Umb.WorkspaceAction.Media.Save')).toBeVisible()
  await expect(page.getByTestId(menuOf('Media'))).toHaveCount(0)

  const alias = await coverKinds(page, ['media'])
  try {
    const priya = await editor(browser, page)
    diagnostics.attach(priya)
    await open(priya, url)
    await expect(priya.getByTestId(menuOf('Media'))).toBeVisible({ timeout: 30_000 })
    await nameField(priya).fill(`${name} typed`)
    await priya.getByTestId(menuOf('Media')).click()
    await expect(priya.getByRole('menuitem', { name: 'Save as new workspace' })).toBeVisible()
    await expect(priya.getByRole('menuitem', { name: 'Save into workspace' })).toHaveCount(0)
    await expect(priya.getByRole('menuitem', { name: 'Save without approval' })).toHaveCount(0)
    await priya.getByRole('menuitem', { name: 'Save as new workspace' }).click()
    const dialog = priya.getByRole('dialog', { name: 'New workspace' })
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(`${name} typed`)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expectSavedIn(priya, `${name} typed`)
    await expect(workspaceSwitch(priya)).toContainText(`${name} typed`, { timeout: 30_000 })
    const workspace = await workspaceNamed(priya, `${name} typed`)
    expect(await nameOf(priya, `media/${key}`, workspace)).toBe(`${name} typed`)
    expect(await nameOf(page, `media/${key}`)).toBe(name)
    // In the workspace it keeps Umbraco's Save.
    await expect(priya.getByTestId('workspace-action:Umb.WorkspaceAction.Media.Save')).toBeVisible({
      timeout: 30_000,
    })
    await priya.context().close()

    await open(page, url)
    await expect(page.getByTestId(menuOf('Media'))).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId(splitOf('Media'))).toHaveCount(0)
    await nameField(page).fill(`${name} now`)
    await page.getByTestId(menuOf('Media')).click()
    await page.getByRole('menuitem', { name: 'Save without approval' }).click()
    const reason = page.getByRole('dialog', { name: 'Save without approval' })
    const go = reason.getByRole('button', { name: 'Save without approval' })
    await expect(go).toBeDisabled({ timeout: 30_000 })
    await reason.getByRole('textbox', { name: 'Reason' }).fill('Rebrand today')
    await go.click()
    await expect.poll(() => nameOf(page, `media/${key}`), { timeout: 30_000 }).toBe(`${name} now`)
    await expect(page.getByRole('dialog', { name: 'New workspace' })).toHaveCount(0)
  } finally {
    await uncover(page, alias)
  }
})

test('a Library item: an administrator’s plain Save keeps the draft in Main; an editor saves into a workspace, one already changing it refused', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Harbour quote')
  const key = await made(
    await page.request.post(`${API}/element`, {
      data: {
        documentType: { id: QUOTE },
        parent: null,
        values: [{ alias: 'body', culture: null, segment: null, value: 'Before' }],
        variants: [{ culture: null, segment: null, name }],
      },
    }),
  )
  const url = `/crombolo/section/library/workspace/element/edit/${key}`
  const alias = await coverKinds(page, ['library'])
  try {
    await open(page, url)
    await expect(page.getByTestId(splitOf('Element'))).toBeVisible({ timeout: 30_000 })
    await expect(button(page, 'Publish without approval')).toBeVisible()
    await expect(button(page, 'Save and publish')).toHaveCount(0)
    await nameField(page).fill(`${name} draft`)
    await button(page, 'Save').click()
    await expect
      .poll(() => nameOf(page, `element/${key}`), { timeout: 30_000 })
      .toBe(`${name} draft`)
    await expect(page.getByRole('dialog', { name: 'New workspace' })).toHaveCount(0)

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
    const changed = await priya.request.put(`${API}/element/${key}`, {
      headers: { 'crombolo-workspace': spring },
      data: {
        values: [{ alias: 'body', culture: null, segment: null, value: 'In spring' }],
        variants: [{ culture: null, segment: null, name: `${name} spring` }],
      },
    })
    expect(changed.status(), await changed.text()).toBe(200)

    await open(priya, url)
    await expect(priya.getByTestId(menuOf('Element'))).toBeVisible({ timeout: 30_000 })
    await expect(button(priya, 'Save and publish')).toHaveCount(0)
    await expect(button(priya, 'Publish without approval')).toHaveCount(0)
    await nameField(priya).fill(`${name} typed`)
    await priya.getByTestId(menuOf('Element')).click()
    await expect(priya.getByRole('menuitem', { name: 'Save without approval' })).toHaveCount(0)
    await priya.getByRole('menuitem', { name: 'Save into workspace' }).click()
    const dialog = priya.getByRole('dialog', { name: 'Save into workspace' })
    const save = dialog.getByRole('button', { name: 'Save', exact: true })
    await dialog.getByRole('radio', { name: new RegExp(SPRING) }).check()
    await expect(dialog.getByRole('alert')).toHaveText(
      `${SPRING} already changes this item. Open it there`,
    )
    await expect(save).toBeDisabled()
    await dialog.getByRole('radio', { name: new RegExp(HARBOUR) }).check()
    await save.click()
    await expectSavedIn(priya, HARBOUR)
    await expect(workspaceSwitch(priya)).toContainText(HARBOUR, { timeout: 30_000 })
    expect(await nameOf(priya, `element/${key}`, harbour)).toBe(`${name} typed`)
    expect(await nameOf(priya, `element/${key}`, spring)).toBe(`${name} spring`)
    expect(await nameOf(page, `element/${key}`)).toBe(`${name} draft`)
    await priya.context().close()
  } finally {
    await uncover(page, alias)
  }
})

test('a type: Save holds the two saves and Save without approval; Save as new workspace leaves Main as it was', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const url = `/crombolo/section/content/structure/workspace/document-type/edit/${PAGE_TYPE}`
  const typeName = async (workspace?: string) =>
    (
      (await (
        await page.request.get(`${API}/document-type/${PAGE_TYPE}`, {
          headers: workspace ? { 'crombolo-workspace': workspace } : {},
        })
      ).json()) as { name: string }
    ).name
  const before = await typeName()
  const alias = await coverKinds(page, ['types'])
  try {
    await open(page, url, typeNameField)
    await expect(page.getByTestId(menuOf('DocumentType'))).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId(splitOf('DocumentType'))).toHaveCount(0)
    const name = unique('Renamed page')
    await typeNameField(page).fill(name)
    await page.getByTestId(menuOf('DocumentType')).click()
    await expect(page.getByRole('menuitem', { name: 'Save without approval' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Save as new workspace' }).click()
    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(name)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expectSavedIn(page, name)
    await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
    expect(await typeName(await workspaceNamed(page, name))).toBe(name)
    expect(await typeName()).toBe(before)
  } finally {
    await page.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))
    await uncover(page, alias)
  }
})

test('a setting: Save is the menu, and Save without approval asks a reason and saves in Main', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const siteName = async () =>
    ((await (await page.request.get(SEO)).json()) as { effective: { siteName?: string } }).effective
      .siteName
  const before = await siteName()
  const SPRING = unique('Spring campaign')
  const spring = (
    (await (await page.request.post(WORKSPACES, { data: { name: SPRING } })).json()) as {
      key: string
    }
  ).key
  const changed = await page.request.put(SEO, {
    headers: { 'crombolo-workspace': spring },
    data: { siteName: 'In spring' },
  })
  expect(changed.status(), await changed.text()).toBe(200)
  const alias = await coverKinds(page, ['settings'])
  const typed = unique('Harbour')
  try {
    await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/settings')
    await settle(page)
    const form = page.locator('crombolo-seo-dashboard')
    const field = form.locator('uui-input[label="Site name"] input')
    await expect(field).toBeVisible({ timeout: 30_000 })
    await field.fill(typed)
    const save = form.locator('crombolo-covered-save uui-button')
    await expect(save).toHaveAttribute('aria-haspopup', 'menu', { timeout: 30_000 })
    await save.click()
    await expect(page.getByRole('menuitem', { name: 'Save as new workspace' })).toBeVisible()
    // One already changing the setting is refused.
    await page.getByRole('menuitem', { name: 'Save into workspace' }).click()
    const into = page.getByRole('dialog', { name: 'Save into workspace' })
    await into.getByRole('radio', { name: new RegExp(SPRING) }).check()
    await expect(into.getByRole('alert')).toHaveText(
      `${SPRING} already changes this item. Open it there`,
    )
    await expect(into.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await into.getByRole('button', { name: 'Cancel' }).click()
    await expect(field).toHaveValue(typed)
    await save.click()
    await page.getByRole('menuitem', { name: 'Save without approval' }).click()
    const reason = page.getByRole('dialog', { name: 'Save without approval' })
    await reason.getByRole('textbox', { name: 'Reason' }).fill('Launch day')
    await reason.getByRole('button', { name: 'Save without approval' }).click()
    await expect.poll(siteName, { timeout: 30_000 }).toBe(typed)
  } finally {
    await uncover(page, alias)
    await page.request.put(SEO, { data: { siteName: before ?? null } })
  }
})

test('a setting and code: Save as new workspace says where it was saved (story 792)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const script = unique('harbour').replace(' ', '-')
  const made = await page.request.post(`${API}/script`, {
    data: { name: `${script}.js`, parent: null, content: '// Before' },
  })
  expect(made.status(), await made.text()).toBe(201)
  const alias = await coverKinds(page, ['settings', 'types'])
  const saveAs = async (name: string) => {
    await page.getByRole('menuitem', { name: 'Save as new workspace' }).click()
    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expectSavedIn(page, name)
    await page.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))
  }
  try {
    await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/settings')
    await settle(page)
    const form = page.locator('crombolo-seo-dashboard')
    const field = form.locator('uui-input[label="Site name"] input')
    await expect(field).toBeVisible({ timeout: 30_000 })
    await field.fill(unique('Harbour'))
    const save = form.locator('crombolo-covered-save uui-button')
    await expect(save).toHaveAttribute('aria-haspopup', 'menu', { timeout: 30_000 })
    await save.click()
    await saveAs(unique('Site name'))

    await page.goto(`/crombolo/section/settings/workspace/script/edit/%2F${script}%25dot%25js`)
    await settle(page)
    await expect(page.getByTestId(menuOf('Script'))).toBeVisible({ timeout: 30_000 })
    await page.getByTestId(menuOf('Script')).click()
    await saveAs(unique('Script'))
  } finally {
    await page.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))
    await uncover(page, alias)
    await page.request.delete(`${API}/script/%2F${script}.js`)
  }
})
