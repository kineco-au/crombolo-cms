/**
 * Story 677: "Undo change" in a workspace's Changes panel asks first, then puts the page
 * back as Main has it, and the panel says nothing is left. Story 679: the panel is a list,
 * and the change chosen in it.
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

test('the Changes panel’s Undo change asks, then puts the page back as Main has it', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const NAME = `Opening ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await sharedPage(page, NAME)
  await goToSection(page, 'Content')
  await settle(page)
  await controlButton(page, 'New workspace').click()
  const made = page.locator('dialog.crombolo-workspace-dialog')
  await made.locator('input[name="name"]').fill('Undoing')
  await made.getByRole('button', { name: 'Create' }).click()
  await expect(switchButton(page)).toContainText('Undoing')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await page.locator('#name-input input').fill(`${NAME} sale`)
  await saveInWorkspace(page).click()
  await expect(page.locator('uui-toast-notification').filter({ hasText: /saved/i })).toBeVisible()
  await settle(page)

  await switchButton(page).click()
  await page
    .locator('crombolo-workspace-switch')
    .getByRole('menuitem', { name: /^Changes/ })
    .click()
  const panel = page.locator('dialog.crombolo-changes-dialog')
  await expect(panel).toHaveAttribute('aria-label', 'Undoing · Changes')
  const row = panel.locator('nav button', { hasText: `${NAME} sale` })
  await expect(row).toContainText('Changed')
  await row.click()
  const chosen = panel.locator('crombolo-workspace-changes main')
  await expect(chosen.locator('h1')).toHaveText(`${NAME} sale`)
  const undo = chosen.getByRole('button', { name: 'Undo change' })

  // Cancelled, nothing changes.
  await undo.click()
  const asked = page.locator('umb-confirm-modal')
  await expect(asked.locator('uui-dialog-layout h3')).toHaveText(
    `Undo the changes to ${NAME} sale?`,
  )
  await expect(asked.locator('#confirm')).toContainText('Undo change')
  await asked.locator('#cancel').click()
  await expect(asked).toHaveCount(0)
  await expect(row).toBeVisible()

  await undo.click()
  await asked.locator('#confirm').click()
  await expect(row).toHaveCount(0)
  await expect(panel).toContainText("Nothing changed. It's as Main has it.")

  const workspace = (
    (await (await page.request.get('/crombolo/crombolo/api/workspaces')).json()) as {
      items: Array<{ key: string; name: string }>
    }
  ).items.find((w) => w.name === 'Undoing')?.key as string
  const read = await page.request.get(`${API}/document/${key}`, {
    headers: { 'crombolo-workspace': workspace },
  })
  expect(((await read.json()) as { variants: Array<{ name: string }> }).variants[0]?.name).toBe(
    NAME,
  )
})
