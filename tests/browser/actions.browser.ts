/**
 * Story 645: server actions in Components. The Actions row lists the site's modules with
 * their count; a module opens in the code editor with its actions beside it, saved in Main;
 * in a workspace the same module opens read-only, Save disabled, saying it is changed in Main.
 */
import { expect, settle, signIn, test, treeRow, workspaceSwitch } from './fixtures.ts'

const MODULE = '/crombolo/section/content/structure/actions?module=notes.ts'

test('the Actions row lists the modules, and one opens with its actions, saved in Main', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  await settle(page)
  const row = page.locator(treeRow('Actions')).first()
  await expect(row).toBeVisible({ timeout: 20_000 })
  await expect(row).toHaveAttribute('label', /^Actions \d+$/)
  await row.locator('#caret-button').first().click()
  const module = page.locator('uui-menu-item[label="notes.ts"]')
  await expect(module).toBeVisible()
  await module.locator('a').first().click()
  await expect(page).toHaveURL(/structure\/actions\?module=notes\.ts/)

  const screen = page.locator('crombolo-action-module')
  await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'notes.ts')
  await expect(screen.getByText('2 actions')).toBeVisible()
  const aside = screen.getByRole('complementary', { name: 'Actions' })
  await expect(aside).toContainText('notes.save')
  await expect(aside).toContainText('notes.remove')
  await expect(screen.getByRole('status')).toHaveCount(0)
  await expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('in a workspace, a module opens read-only and says it is changed in Main', async ({
  page,
}) => {
  await signIn(page)
  const name = `Actions ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(made.status(), await made.text()).toBeLessThan(300)
  const { key } = (await made.json()) as { key: string }
  await page.evaluate(
    ([key, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name })),
    [key, name],
  )
  await page.goto(MODULE)
  await settle(page)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })

  const screen = page.locator('crombolo-action-module')
  await expect(screen.getByRole('status')).toHaveText('Actions are changed in Main.')
  await expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expect(screen.getByRole('complementary', { name: 'Actions' })).toContainText('notes.save')
})
