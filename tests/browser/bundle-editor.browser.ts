/**
 * Story 233: Crombolo's Bundle Editor, in place of Umbraco's package builder.
 * Only the running back office shows that the editor mounts on the Created
 * view's routes, that its tabs are drawn with Umbraco's own inputs, and that a
 * bundle it creates opens again with what was saved, its forms (story 226)
 * among it, which a site bundle alone offers (story 752).
 */
import { expect, signIn, test } from './fixtures.ts'

// Bundles is a Settings tool (story 238); Created is its third tab.
const CREATED = '/crombolo/section/settings/dashboard/bundles/created'

test('the Bundle Editor creates a bundle, lists it, and opens it again on every tab', async ({
  page,
}) => {
  await signIn(page)
  await page.goto(`${CREATED}/package-builder/create`)

  const editor = page.locator('crombolo-bundle-editor')
  // The Bundles tool has no tree, so there is no sidebar to wait for.
  await expect(editor).toHaveCount(1, { timeout: 30_000 })
  await expect(page.locator('umb-workspace-package-builder')).toHaveCount(0)
  const tabs = editor.locator('uui-tab')
  await expect(tabs).toHaveText([
    'Content',
    'Types',
    'Code',
    'Language',
    'Forms',
    'Workflows',
    'User groups',
  ])
  await editor.locator('uui-tab', { hasText: 'Forms' }).click()
  // It is an extension until it is said to be a site bundle.
  await expect(editor.getByText('Forms go in a site bundle.')).toBeVisible()
  await expect(editor.locator('uui-checkbox', { hasText: 'Write to the cove' })).toHaveCount(0)
  await editor.locator('uui-tab', { hasText: 'Workflows' }).click()
  await expect(editor.getByText('This site has no approval workflows.')).toBeVisible()

  const name = `Bundle ${Date.now()}`
  await editor.getByLabel('Name of the bundle').fill(name)
  await editor.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('Bundle created').first()).toBeVisible()
  await expect(editor.getByRole('button', { name: 'Download' })).toBeVisible()

  const row = page.getByRole('row', { name: new RegExp(name) })
  await page.goto(`${CREATED}/overview`)
  await row.getByRole('button', { name: 'Name and version' }).click()
  await page
    .getByLabel('What it is for')
    .selectOption({ label: 'A site bundle, to move this site to another environment' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row).toContainText('a site bundle')
  await row.getByRole('button', { name: 'Edit' }).click()
  const reopened = page.locator('crombolo-bundle-editor')
  await expect(reopened.getByLabel('Name of the bundle')).toHaveValue(name)

  const inputs: Record<string, string> = {
    Content: 'umb-input-document',
    Types: 'umb-input-document-type',
    Code: 'umb-input-entity',
    Language: 'umb-input-language',
  }
  for (const [tab, input] of Object.entries(inputs)) {
    await reopened.locator('uui-tab', { hasText: tab }).click()
    await expect(reopened.locator(input).first()).toBeVisible()
  }
  await reopened.locator('uui-tab', { hasText: 'Forms' }).click()
  await reopened.locator('uui-checkbox', { hasText: 'Write to the cove' }).click()
  await reopened.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Bundle saved').first()).toBeVisible()
  await page.reload()
  await reopened.locator('uui-tab', { hasText: 'Forms' }).click()
  await expect(reopened.getByLabel('Write to the cove')).toBeChecked()
})

test('an address from the old Bundles section opens the same screen in Settings', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/packages/view/installed?bundle=missing')
  await expect(page).toHaveURL(
    /\/section\/settings\/dashboard\/extensions\/installed\?bundle=missing$/,
    {
      timeout: 30_000,
    },
  )
  await expect(page.locator('crombolo-bundles-tool uui-tab[active]')).toHaveAttribute(
    'label',
    'Installed',
  )
  // No header tab for it any more.
  await expect(
    page.locator('umb-backoffice-header-sections').getByRole('tab', { name: 'Bundles' }),
  ).toHaveCount(0)
})
