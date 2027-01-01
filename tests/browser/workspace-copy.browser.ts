/**
 * Story 678: "Copy to workspace…" in a workspace's Changes panel opens a dialog to pick the
 * workspace and Copy or Move; a move lands the page there, says so, and leaves the panel
 * with nothing in it. Story 679: the panel is a list, and the change chosen in it.
 */
import type { Page } from '@playwright/test'
import {
  workspaceControl as controlButton,
  expect,
  goToSection,
  saveInWorkspace,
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

test('Copy to workspace moves a page into another workspace, and says where it is', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const NAME = `Menu ${Math.random().toString(36).slice(2, 7)}`
  const TARGET = `Summer ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await sharedPage(page, NAME)
  const opened = await page.request.post(WORKSPACES, { data: { name: TARGET } })
  expect(opened.status()).toBe(201)
  const target = ((await opened.json()) as { key: string }).key
  await goToSection(page, 'Content')
  await settle(page)
  await controlButton(page, 'New workspace').click()
  const made = page.locator('dialog.crombolo-workspace-dialog')
  await made.locator('input[name="name"]').fill('Copying')
  await made.getByRole('button', { name: 'Create' }).click()
  await expect(switchButton(page)).toContainText('Copying')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await page.locator('#name-input input').fill(`${NAME} spring`)
  await saveInWorkspace(page).click()
  await expect(page.locator('uui-toast-notification').filter({ hasText: /saved/i })).toBeVisible()
  await settle(page)

  await switchButton(page).click()
  await page
    .locator('crombolo-workspace-switch')
    .getByRole('menuitem', { name: /^Changes/ })
    .click()
  const panel = page.locator('dialog.crombolo-changes-dialog')
  const row = panel.locator('nav button', { hasText: `${NAME} spring` })
  await row.click()
  await panel
    .locator('crombolo-workspace-changes main')
    .getByRole('button', { name: 'Copy to workspace…' })
    .click()

  const dialog = page.locator('dialog.crombolo-copy-dialog')
  await expect(dialog).toHaveAttribute('aria-label', `Copy ${NAME} spring to a workspace`)
  const go = dialog.locator('uui-button[look="primary"]')
  await expect(go).toHaveAttribute('disabled', '')
  await dialog.getByLabel(TARGET).check()
  await dialog.getByLabel('Move').check()
  await expect(go).toHaveAttribute('label', 'Move')
  await go.click()

  const done = page.locator('dialog.crombolo-copy-dialog', { hasText: 'is in' })
  await expect(done).toContainText(`${NAME} spring is in ${TARGET}.`)
  await done.getByRole('button', { name: 'Back to changes' }).click()
  await expect(done).toHaveCount(0)
  await expect(row).toHaveCount(0)
  await expect(panel).toContainText("Nothing changed. It's as Main has it.")

  const read = await page.request.get(`${API}/document/${key}`, {
    headers: { 'crombolo-workspace': target },
  })
  expect(((await read.json()) as { variants: Array<{ name: string }> }).variants[0]?.name).toBe(
    `${NAME} spring`,
  )
})
