/**
 * Story 841: a tab whose workspace was published or deleted by someone else goes to Main at the
 * same page and says so until the message is closed; a page Main does not have opens Content;
 * with something unsaved nothing moves until the person chooses, and nothing is written to Main;
 * and the preview does the same.
 */
import type { Page } from '@playwright/test'
import {
  type Diagnostics,
  expect,
  saveInWorkspace,
  settle,
  signIn,
  test,
  toasts,
  workspaceSwitch,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

const editAddress = (key: string) => `/crombolo/section/content/workspace/document/edit/${key}`

async function homePage(page: Page, name: string, workspace?: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    headers: workspace ? { 'crombolo-workspace': workspace } : {},
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

async function openWorkspace(page: Page, name: string): Promise<{ key: string; name: string }> {
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok(), await made.text()).toBe(true)
  return { key: ((await made.json()) as { key: string }).key, name }
}

/** The tab put in the workspace, with the page open there. */
async function openIn(page: Page, workspace: { key: string; name: string }, key: string) {
  await page.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    workspace,
  )
  await page.goto(editAddress(key))
  await settle(page)
  await expect(page.locator('#name-input input')).toBeVisible({ timeout: 30_000 })
  await expect(workspaceSwitch(page)).toContainText(workspace.name, { timeout: 30_000 })
}

async function deleteWorkspace(page: Page, key: string) {
  expect((await page.request.delete(`${WORKSPACES}/${key}`)).status()).toBe(204)
}

/** What a workspace that has gone answers, and what loading the page again cuts short. */
const allowGone = (diagnostics: Diagnostics) =>
  diagnostics.allowed.push(
    '404',
    '409',
    'net::ERR_ABORTED',
    'provideAt is not a function',
    'Tree context is not set',
  )

/** Every change the tab sends to the Management API, by the workspace it names. */
function writes(page: Page): Array<string | undefined> {
  const sent: Array<string | undefined> = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/management/api/'))
      sent.push(request.headers()['crombolo-workspace'])
  })
  return sent
}

test('a published workspace leaves the tab in Main, at the same page, until the message is closed', async ({
  page,
  diagnostics,
}) => {
  allowGone(diagnostics)
  await signIn(page)
  const name = unique('Harbour walk')
  const key = await homePage(page, name)
  const workspace = await openWorkspace(page, unique('Walk changes'))
  await openIn(page, workspace, key)

  const published = await page.request.post(`${WORKSPACES}/${workspace.key}/publish`, {
    data: { accept: [] },
  })
  expect(published.status(), await published.text()).toBe(200)
  await page.reload()

  const said = toasts(page).filter({
    hasText: `${workspace.name} was published. You are now in Main.`,
  })
  await expect(said).toBeVisible({ timeout: 30_000 })
  await expect(workspaceSwitch(page)).toContainText('Main')
  await expect(page.locator('#name-input input')).toHaveValue(name, { timeout: 30_000 })
  expect(new URL(page.url()).pathname).toContain(`/edit/${key}`)

  await page.reload()
  await expect(said).toBeVisible({ timeout: 30_000 })
  await said.getByRole('button').click()
  await expect(said).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#name-input input')).toHaveValue(name, { timeout: 30_000 })
  await expect(said).toHaveCount(0)
})

test('a page Main does not have opens Content', async ({ page, diagnostics }) => {
  allowGone(diagnostics)
  await signIn(page)
  const workspace = await openWorkspace(page, unique('Autumn'))
  const key = await homePage(page, unique('Only here'), workspace.key)
  await openIn(page, workspace, key)

  await deleteWorkspace(page, workspace.key)
  await page.reload()
  await expect(
    toasts(page).filter({
      hasText: `${workspace.name} was deleted, or is no longer open to you. You are now in Main.`,
    }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(page).toHaveURL(/\/section\/content/)
  expect(page.url()).not.toContain(key)
})

test('unsaved changes stay until the person chooses, and are never written to Main', async ({
  page,
  diagnostics,
}) => {
  allowGone(diagnostics)
  await signIn(page)
  const name = unique('Opening hours')
  const key = await homePage(page, name)
  const workspace = await openWorkspace(page, unique('Hours'))
  await openIn(page, workspace, key)
  const sent = writes(page)

  const field = page.locator('#name-input input')
  await field.fill(`${name} typed`)
  await deleteWorkspace(page, workspace.key)
  await saveInWorkspace(page).click()

  const said = toasts(page).filter({ hasText: 'Nothing more can be saved in it.' })
  await expect(said).toBeVisible({ timeout: 30_000 })
  await expect(field).toHaveValue(`${name} typed`)
  await expect(workspaceSwitch(page)).toContainText(workspace.name)

  await said.getByRole('button', { name: 'Go to Main' }).click()
  await page.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(field).toHaveValue(`${name} typed`)

  await said.getByRole('button', { name: 'Go to Main' }).click()
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(toasts(page).filter({ hasText: 'You are now in Main.' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(workspaceSwitch(page)).toContainText('Main')
  await expect(field).toHaveValue(name, { timeout: 30_000 })
  expect(sent.length).toBeGreaterThan(0)
  expect(sent.every((header) => header === workspace.key)).toBe(true)
})

test("the preview of a workspace that has gone is Main's, and says so", async ({
  page,
  diagnostics,
}) => {
  allowGone(diagnostics)
  await signIn(page)
  const key = await homePage(page, unique('Previewed'))
  const workspace = await openWorkspace(page, unique('Preview changes'))
  const entered = await page.request.get(`${API}/document/${key}/preview-url`, {
    headers: { 'crombolo-workspace': workspace.key },
  })
  expect(entered.status()).toBe(200)
  await page.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    workspace,
  )
  await page.goto(`/crombolo/preview?id=${key}`)
  const title = page.frameLocator('iframe').first().getByRole('heading', { name: 'Before' })
  await expect(title).toBeVisible({ timeout: 30_000 })

  await deleteWorkspace(page, workspace.key)
  await page.reload()
  await expect(
    toasts(page).filter({ hasText: `${workspace.name} was deleted, or is no longer open to you.` }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(title).toBeVisible({ timeout: 30_000 })
})
