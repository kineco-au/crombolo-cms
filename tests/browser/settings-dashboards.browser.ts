/**
 * Crombolo's own Settings dashboards open without an error: each is an Umbraco
 * element, which the section gives a context when it shows it.
 */
import { expect, signIn, test } from './fixtures.ts'

const DASHBOARDS = {
  addresses: 'crombolo-addresses-dashboard',
  'upgrades-and-imports': 'crombolo-changes-dashboard',
  'audit-log': 'crombolo-audit-dashboard',
  'background-jobs': 'crombolo-jobs-dashboard',
  commerce: 'crombolo-commerce-dashboard',
}

test('the Settings dashboards open without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await signIn(page)
  for (const [pathname, element] of Object.entries(DASHBOARDS)) {
    await page.goto(`/crombolo/section/settings/dashboard/${pathname}`)
    await expect(page.locator(element)).toBeVisible({ timeout: 30_000 })
  }
  expect(errors.filter((message) => message.includes('provideContext'))).toEqual([])
})

test('Settings, Commerce says how to name a shop on a site that sells nothing (story 574)', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/commerce')
  const screen = page.locator('crombolo-commerce-dashboard')
  await expect(screen.getByText("This site doesn't sell through a shop.")).toBeVisible({
    timeout: 30_000,
  })
  await expect(screen.getByText('crombolo.config.ts')).toBeVisible()
})

test('a service account is made in Settings, its secret shown once (story 433)', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/service-accounts')
  const screen = page.locator('crombolo-service-accounts')
  await screen.getByRole('button', { name: 'New service account' }).click()
  await screen.getByLabel('Name').fill('Nightly importer')
  await screen.locator('uui-checkbox[label="Writers"]').click()
  await screen.getByRole('button', { name: 'Create' }).click()
  await expect(screen.getByRole('heading', { name: 'Nightly importer' })).toBeVisible()
  await screen.getByRole('button', { name: 'Add a client id' }).click()
  await expect(screen.getByText('Copy this secret now')).toBeVisible()
  await screen.getByRole('button', { name: 'All service accounts' }).click()
  await expect(screen.getByRole('button', { name: 'Nightly importer' })).toBeVisible()
  await expect(screen.getByText('Copy this secret now')).toBeHidden()
})
