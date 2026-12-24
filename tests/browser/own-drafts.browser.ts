/**
 * Story 784: a page open in Main leads back to the person's own draft of it in a workspace: a
 * line at the top of its screen, opened there in one click, and the same line in *Save as new
 * workspace*.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const SAVE = 'Umb.WorkspaceAction.Document.Save'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

async function homePage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const answer = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.headers()['umb-generated-resource'] as string
}

/** The page's title saved in a workspace, as an earlier visit there would have. */
async function savedIn(page: Page, key: string, workspace: string, title: string) {
  const headers = { 'crombolo-workspace': workspace }
  const read = await page.request.get(`${API}/document/${key}`, { headers })
  const document = (await read.json()) as Record<string, unknown>
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': read.headers().etag ?? '' },
    data: { ...document, values: [{ alias: 'title', culture: null, segment: null, value: title }] },
  })
  expect(saved.status(), await saved.text()).toBe(200)
}

const line = (page: Page) => page.locator('crombolo-drafts-line')
const arrow = (page: Page) =>
  page
    .locator('uui-button-group')
    .filter({ has: page.getByTestId(`workspace-action:${SAVE}`) })
    .locator('umb-workspace-action-menu #popover-trigger')

async function openPage(page: Page, key: string) {
  await page.evaluate(() => sessionStorage.removeItem('crombolo.workspace'))
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  return title
}

test('a page in Main says the person’s own draft of it, and opens it there in one click', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const key = await homePage(page, unique('Prices'))
  const name = unique('Spring sale')
  const answer = await page.request.post(WORKSPACES, { data: { name } })
  const workspace = ((await answer.json()) as { key: string }).key
  await savedIn(page, key, workspace, 'Spring prices')

  const title = await openPage(page, key)
  await expect(line(page)).toContainText(`You changed this in ${name}, just now`, {
    timeout: 30_000,
  })

  // Save as new workspace says so too, and still lets them go on.
  await arrow(page).click()
  await page.getByRole('menuitem', { name: 'Save as new workspace', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  await expect(dialog).toContainText(`You changed this in ${name}`)
  await expect(dialog.getByRole('link', { name: 'Open it there' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await line(page).getByRole('button', { name: 'Open it there' }).click()
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  await expect(title).toHaveValue('Spring prices', { timeout: 30_000 })
  // In the workspace it is about, the line says nothing of it.
  await expect(line(page).getByRole('button', { name: 'Open it there' })).toHaveCount(0)
})
