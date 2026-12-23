/**
 * Aliases made from names, as in Umbraco's own editors: something new has its
 * alias follow its name, locked, until it is saved or written by hand; a saved
 * one stays locked, and says what unlocking it changes.
 */
import { expect, signIn, test } from './fixtures.ts'

const aliasOf = (host: import('@playwright/test').Locator) => host.locator('uui-input').first()

test('a new workflow and its stages take aliases from their names, or keep one written', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/workflows?new=')
  const designer = page.locator('crombolo-workflow-designer')
  // Story 687: the workflow's name and alias in the header, as a page type's are, the alias
  // in camel case, as its file exports it.
  const header = designer.locator('umb-input-with-alias')
  await header.getByRole('textbox', { name: 'Name', exact: true }).fill('Legal sign off')
  await expect(header).toHaveJSProperty('alias', 'legalSignOff')

  await designer.getByRole('tab', { name: 'Stages' }).click()
  await designer
    .locator('uui-box.stage')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Legal review')
  const stageAlias = designer.locator('crombolo-alias-input')
  await expect(aliasOf(stageAlias)).toHaveJSProperty('value', 'legal-review')

  // Written by hand, the alias stays when the name changes.
  await stageAlias.getByRole('button', { name: /^Unlock/ }).click()
  await stageAlias.locator('uui-input input').fill('legal')
  await stageAlias.locator('uui-input input').blur()
  await designer
    .locator('uui-box.stage')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Legal check')
  await expect(aliasOf(stageAlias)).toHaveJSProperty('value', 'legal')
  // New, so unlocking it warns of nothing.
  await expect(stageAlias.getByRole('status')).toHaveCount(0)
})
