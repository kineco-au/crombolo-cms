/**
 * Story 721: Save and preview in a workspace opens the workspace's draft of the page, rendered
 * with the template the workspace changed; in Main, the same page previews with Main's draft
 * and template, as before.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

async function homePage(page: Page, name: string): Promise<string> {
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
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

/** A workspace whose copy of the home page's template says so above the title: its key. */
async function workspaceWithTemplate(page: Page, name: string): Promise<string> {
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok()).toBe(true)
  const key = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': key }
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  expect(content).toContain('<main>')
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: { content: content.replace('<main>', '<main><p>From the workspace</p>') },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)
  return key
}

async function openPage(page: Page, key: string) {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  return title
}

/** The tab in a workspace, or with none, in Main. */
const inWorkspace = (page: Page, workspace?: { key: string; name: string }) =>
  page.evaluate((chosen) => {
    if (chosen) sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen))
    else sessionStorage.removeItem('crombolo.workspace')
  }, workspace)

/** Save and preview: the preview window's framed page. */
async function saveAndPreview(page: Page) {
  const opened = page.context().waitForEvent('page', { timeout: 30_000 })
  await page
    .locator('umb-workspace-footer')
    .getByRole('button', { name: 'Save and preview', exact: true })
    .click()
  const preview = await opened
  await preview.waitForLoadState()
  return { preview, frame: preview.frameLocator('iframe').first() }
}

test("Save and preview in a workspace shows its draft, with its template; Main's shows Main's", async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const name = unique('Harbour walk')
  const key = await homePage(page, name)
  const changes = unique('Walk changes')
  const workspace = { key: await workspaceWithTemplate(page, changes), name: changes }

  await inWorkspace(page, workspace)
  const title = await openPage(page, key)
  await expect(workspaceSwitch(page)).toContainText(workspace.name, { timeout: 30_000 })
  await title.fill('Typed in the workspace')
  const first = await saveAndPreview(page)
  await expect(first.frame.getByRole('heading', { name: 'Typed in the workspace' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(first.frame.getByText('From the workspace')).toBeVisible()
  await first.preview.close()

  await inWorkspace(page)
  const inMain = await openPage(page, key)
  await expect(workspaceSwitch(page)).toContainText('Main', { timeout: 30_000 })
  await expect(inMain).toHaveValue('Before')
  await inMain.fill('Typed in Main')
  const second = await saveAndPreview(page)
  await expect(second.frame.getByRole('heading', { name: 'Typed in Main' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(second.frame.getByText('From the workspace')).toHaveCount(0)
  await second.preview.close()
})
