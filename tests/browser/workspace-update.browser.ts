/**
 * Story 679: a page the workspace changed that Main changed since is marked "Changed in Main"
 * in the Changes list and on its own screen; *Update from Main* opens the update view where
 * both changed its title, *Side by side* or *Combined* is remembered, and the answer chosen
 * is what the workspace then has.
 */
import type { Page } from '@playwright/test'
import {
  workspaceControl as controlButton,
  expect,
  goToSection,
  settle,
  signIn,
  workspaceSwitch as switchButton,
  test,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/umbraco/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function sharedPage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

/** Sets the page's title, in the workspace or, with none, in Main. */
async function retitle(page: Page, key: string, title: string, workspace?: string) {
  const headers: Record<string, string> = workspace ? { 'crombolo-workspace': workspace } : {}
  const read = await page.request.get(`${API}/document/${key}`, { headers })
  const document = (await read.json()) as { values: Array<{ alias: string; value: unknown }> }
  const put = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
    data: {
      ...document,
      values: document.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v)),
    },
  })
  expect(put.status(), await put.text()).toBe(200)
}

const titleIn = async (page: Page, key: string, workspace: string) =>
  (
    (await (
      await page.request.get(`${API}/document/${key}`, {
        headers: { 'crombolo-workspace': workspace },
      })
    ).json()) as { values: Array<{ alias: string; value: unknown }> }
  ).values.find((v) => v.alias === 'title')?.value

/** A page whose title the new workspace and then Main both changed, apart. */
async function bothChanged(page: Page, workspaceName: string) {
  const NAME = `Hours ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await sharedPage(page, NAME)
  await goToSection(page, 'Content')
  await settle(page)
  await controlButton(page, 'New workspace').click()
  const made = page.locator('dialog.crombolo-workspace-dialog')
  await made.locator('input[name="name"]').fill(workspaceName)
  await made.getByRole('button', { name: 'Create' }).click()
  await expect(switchButton(page)).toContainText(workspaceName, { timeout: 30_000 })
  const workspace = (
    (await (await page.request.get(WORKSPACES)).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === workspaceName)?.key as string
  await retitle(page, key, 'Every day, 9 to 7', workspace)
  await retitle(page, key, 'Every day, 9 to 6')
  return { NAME, key, workspace }
}

test('the Changes list marks it, and the update view keeps Main’s title', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const { NAME, key, workspace } = await bothChanged(page, 'Updating')

  await switchButton(page).click()
  await page
    .locator('crombolo-workspace-switch')
    .getByRole('menuitem', { name: /^Changes/ })
    .click()
  const panel = page.locator('dialog.crombolo-changes-dialog')
  await expect(panel).toHaveAttribute('aria-label', 'Updating · Changes')
  const row = panel.locator('nav button', { hasText: NAME })
  await expect(row).toContainText('Changed')
  await expect(row).toContainText('Changed in Main')
  await row.click()
  const chosen = panel.locator('crombolo-workspace-changes main')
  await expect(chosen.getByRole('button', { name: 'Copy to workspace…' })).toBeVisible()
  await expect(chosen.getByRole('button', { name: 'Undo change' })).toBeVisible()
  const cards = chosen.locator('crombolo-change-cards')
  await expect(cards.locator('section', { hasText: 'Every day, 9 to 7' })).toContainText(
    'Every day, 9 to 6',
  )

  // Combined, remembered for the next visit.
  await chosen.getByRole('button', { name: 'Combined' }).click()
  await expect(chosen.getByRole('button', { name: 'Combined' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(cards.locator('.combined').first()).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('crombolo.changes.view'))).toBe('combined')

  await chosen.getByRole('button', { name: 'Update from Main' }).click()
  const view = panel.locator('crombolo-update-view')
  await expect(view.locator('h1')).toHaveText(`Update ${NAME} from Main`)
  await expect(view.getByRole('button', { name: 'Combined' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await view.getByRole('button', { name: 'Side by side' }).click()
  const clash = view.locator('fieldset').first()
  await expect(clash.getByLabel('Keep mine')).toBeChecked()
  // A page's clash has no Edit: only a file's block is written by hand.
  await expect(clash.getByLabel('Edit')).toHaveCount(0)
  await clash.getByLabel("Keep Main's").check()
  await view.getByRole('button', { name: 'Update' }).click()

  await expect(view).toHaveCount(0)
  await expect(row).not.toContainText('Changed in Main')
  await expect(chosen.getByRole('button', { name: 'Update from Main' })).toHaveCount(0)
  expect(await titleIn(page, key, workspace)).toBe('Every day, 9 to 6')
})

test('the page’s screen says Changed in Main, and its update view keeps mine', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const { NAME, key, workspace } = await bothChanged(page, 'On screen')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await expect(page.locator('#name-input input')).toHaveValue(NAME, { timeout: 30_000 })
  const line = page.locator('crombolo-changed-in-main')
  await expect(line).toContainText('Changed in Main', { timeout: 15_000 })
  await line.getByRole('button', { name: 'Update from Main' }).click()
  const view = line.locator('crombolo-update-view')
  await expect(view.locator('h1')).toHaveText(`Update ${NAME} from Main`)
  // Cancelled, the screen is as it was.
  await view.getByRole('button', { name: 'Cancel' }).click()
  await expect(view).toHaveCount(0)
  await expect(line).toContainText('Changed in Main')

  await line.getByRole('button', { name: 'Update from Main' }).click()
  await expect(view.locator('fieldset').first().getByLabel('Keep mine')).toBeChecked()
  await view.getByRole('button', { name: 'Update' }).click()
  await expect(page.locator('crombolo-changed-in-main .line')).toHaveCount(0)
  expect(await titleIn(page, key, workspace)).toBe('Every day, 9 to 7')
})
