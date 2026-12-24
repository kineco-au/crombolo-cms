/**
 * Story 777: where nothing covers an item and Main can be changed, Umbraco's own *Save* and
 * *Save and preview* are split: a click does what it did, and the menu holds *Save as new
 * workspace* and *Save into workspace*. *Save and publish* is as it was.
 */
import type { Page } from '@playwright/test'
import { expect, saveInWorkspace, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const SEO = '/crombolo/crombolo/api/seo/settings'
const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'
const PAGE_TYPE = 'bf568bcf-9e04-4ef2-ba37-e582717178e3'
const SAVE = 'Umb.WorkspaceAction.Document.Save'
const PREVIEW = 'Umb.WorkspaceAction.Document.SaveAndPreview'
const MEDIA_SAVE = 'Umb.WorkspaceAction.Media.Save'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`
const inWorkspace = (key?: string): Record<string, string> =>
  key ? { 'crombolo-workspace': key } : {}

const made = async (page: Page, path: string, data: unknown) => {
  const answer = await page.request.post(`${API}/${path}`, { data })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.headers()['umb-generated-resource'] as string
}

async function homeType(page: Page): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return types.items.find((t) => t.name === 'Home Page')?.id as string
}

async function homePage(page: Page, name: string): Promise<string> {
  return made(page, 'document', {
    documentType: { id: await homeType(page) },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
    variants: [{ culture: null, segment: null, name }],
  })
}

const openedWorkspace = async (page: Page, name: string) =>
  (
    (await (await page.request.post(WORKSPACES, { data: { name } })).json()) as {
      key: string
    }
  ).key

const workspaceNamed = async (page: Page, name: string) =>
  (
    (await (await page.request.get(WORKSPACES)).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === name)?.key as string

const titleOf = async (page: Page, key: string, workspace?: string) =>
  (
    (await (
      await page.request.get(`${API}/document/${key}`, { headers: inWorkspace(workspace) })
    ).json()) as { values: Array<{ alias: string; value: unknown }> }
  ).values.find((v) => v.alias === 'title')?.value

const mediaName = async (page: Page, key: string, workspace?: string) =>
  (
    (await (
      await page.request.get(`${API}/media/${key}`, { headers: inWorkspace(workspace) })
    ).json()) as { variants: Array<{ name: string }> }
  ).variants[0]?.name

/** A button of the bar by its alias, and the arrow that opens its menu. */
const main = (page: Page, alias: string) => page.getByTestId(`workspace-action:${alias}`)
const arrow = (page: Page, alias: string) =>
  page
    .locator('uui-button-group')
    .filter({ has: main(page, alias) })
    .locator('umb-workspace-action-menu #popover-trigger')
const choice = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

async function openPage(page: Page, key: string) {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  await expect(arrow(page, SAVE)).toBeVisible({ timeout: 30_000 })
  return title
}

const inMain = (page: Page) => page.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))

test('a page: Save saves in Main, and its menu saves into a new workspace or a chosen one', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Summer opening hours')
  const key = await homePage(page, name)
  const title = await openPage(page, key)
  await title.fill('Saved in Main')
  await main(page, SAVE).click()
  await expect.poll(() => titleOf(page, key), { timeout: 30_000 }).toBe('Saved in Main')
  await expect(workspaceSwitch(page)).toContainText('Main')

  // Cancelled, nothing is opened and what was typed stays.
  await title.fill('Can wait')
  await arrow(page, SAVE).click()
  await choice(page, 'Save as new workspace').click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(name)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(title).toHaveValue('Can wait')
  expect(await workspaceNamed(page, name)).toBeUndefined()

  await arrow(page, SAVE).click()
  await choice(page, 'Save as new workspace').click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  const first = await workspaceNamed(page, name)
  expect(await titleOf(page, key, first)).toBe('Can wait')
  expect(await titleOf(page, key)).toBe('Saved in Main')
  // In the workspace Save is the bar's one main button (story 793).
  await expect(saveInWorkspace(page)).toBeVisible({ timeout: 30_000 })
  await expect(arrow(page, SAVE)).toHaveCount(0)

  const HARBOUR = unique('Harbour news')
  const harbour = await openedWorkspace(page, HARBOUR)
  await inMain(page)
  await openPage(page, key)
  await title.fill('With the others')
  await arrow(page, SAVE).click()
  await choice(page, 'Save into workspace').click()
  const into = page.getByRole('dialog', { name: 'Save into workspace' })
  await into.getByRole('radio', { name: new RegExp(name) }).check()
  await expect(into.getByRole('alert')).toContainText(`${name} already changes this page.`)
  await expect(into.getByRole('link', { name: 'Open it there' })).toBeVisible()
  await expect(into.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await into.getByRole('radio', { name: new RegExp(HARBOUR) }).check()
  await into.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(workspaceSwitch(page)).toContainText(HARBOUR, { timeout: 30_000 })
  expect(await titleOf(page, key, harbour)).toBe('With the others')
  expect(await titleOf(page, key)).toBe('Saved in Main')
})

test('a page: Save and preview has the same menu, and Save and publish keeps its own', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Spring opening hours')
  const key = await homePage(page, name)
  const title = await openPage(page, key)
  await arrow(page, 'Umb.WorkspaceAction.Document.SaveAndPublish').click()
  await expect(choice(page, 'Save as new workspace').filter({ visible: true })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await title.fill('Previewed')
  await expect(main(page, PREVIEW)).toHaveAttribute('label', 'Save and preview')
  await arrow(page, PREVIEW).click()
  await choice(page, 'Save as new workspace').click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  const preview = page.context().waitForEvent('page', { timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    (await preview).frameLocator('iframe').first().getByRole('heading', { name: 'Previewed' }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  expect(await titleOf(page, key)).toBe('Before')
})

test('a media item: Save saves in Main, and its menu saves into a new workspace', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Harbour at dusk')
  const key = await made(page, 'media', {
    mediaType: { id: FOLDER },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${key}`)
  await settle(page)
  const field = page.locator('#name-input input')
  await expect(field).toBeVisible({ timeout: 30_000 })
  await expect(arrow(page, MEDIA_SAVE)).toBeVisible({ timeout: 30_000 })
  await field.fill(`${name} now`)
  await main(page, MEDIA_SAVE).click()
  await expect.poll(() => mediaName(page, key), { timeout: 30_000 }).toBe(`${name} now`)

  await field.fill(`${name} later`)
  await arrow(page, MEDIA_SAVE).click()
  await expect(choice(page, 'Save without approval')).toHaveCount(0)
  await choice(page, 'Save as new workspace').click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(workspaceSwitch(page)).toContainText(`${name} later`, { timeout: 30_000 })
  const workspace = await workspaceNamed(page, `${name} later`)
  expect(await mediaName(page, key, workspace)).toBe(`${name} later`)
  expect(await mediaName(page, key)).toBe(`${name} now`)
})

test('a setting: Save saves in Main, with the two choices beside it', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const siteName = async (workspace?: string) =>
    (
      (await (await page.request.get(SEO, { headers: inWorkspace(workspace) })).json()) as {
        effective: { siteName?: string }
      }
    ).effective.siteName
  const before = await siteName()
  try {
    await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/settings')
    await settle(page)
    const form = page.locator('crombolo-seo-dashboard')
    const field = form.locator('uui-input[label="Site name"] input')
    const now = unique('Harbour')
    await field.fill(now)
    const more = form.getByRole('button', { name: 'More: Save' })
    await expect(more).toBeVisible({ timeout: 30_000 })
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(siteName, { timeout: 30_000 }).toBe(now)

    await field.fill('Later')
    await more.click()
    await choice(page, 'Save as new workspace').click()
    const dialog = page.getByRole('dialog', { name: 'New workspace' })
    const workspace = unique('Rename')
    await dialog.getByRole('textbox', { name: 'Name' }).fill(workspace)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    // Settings has no switch in its header: the tab keeps the workspace it is in.
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('crombolo.workspace')), {
        timeout: 30_000,
      })
      .toContain(workspace)
    expect(await siteName(await workspaceNamed(page, workspace))).toBe('Later')
    expect(await siteName()).toBe(now)
  } finally {
    await page.request.put(SEO, { data: { siteName: before ?? null } })
  }
})

test('a new page, a Library item and a type have the two choices beside Save', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const offered = async (url: string, alias: string) => {
    await page.goto(`/crombolo/section/${url}`)
    await settle(page)
    await arrow(page, alias).click({ timeout: 30_000 })
    await expect(choice(page, 'Save as new workspace')).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await offered(
    `content/workspace/document/create/parent/document-root/null/${await homeType(page)}`,
    SAVE,
  )
  const quote = await made(page, 'element', {
    documentType: { id: QUOTE },
    parent: null,
    values: [{ alias: 'body', culture: null, segment: null, value: 'Before' }],
    variants: [{ culture: null, segment: null, name: unique('Harbour quote') }],
  })
  await offered(`library/workspace/element/edit/${quote}`, 'Umb.WorkspaceAction.Element.Save')
  await offered(
    `content/structure/workspace/document-type/edit/${PAGE_TYPE}`,
    'Crombolo.WorkspaceAction.DocumentType.Save',
  )

  // A type saved into a new workspace leaves Main's as it was.
  const typeName = async (workspace?: string) =>
    (
      (await (
        await page.request.get(`${API}/document-type/${PAGE_TYPE}`, {
          headers: inWorkspace(workspace),
        })
      ).json()) as { name: string }
    ).name
  const before = await typeName()
  const name = unique('Renamed page')
  await page.getByRole('textbox', { name: 'Enter a name...' }).fill(name)
  await arrow(page, 'Crombolo.WorkspaceAction.DocumentType.Save').click()
  await choice(page, 'Save as new workspace').click()
  await page
    .getByRole('dialog', { name: 'New workspace' })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  expect(await typeName(await workspaceNamed(page, name))).toBe(name)
  expect(await typeName()).toBe(before)
})
