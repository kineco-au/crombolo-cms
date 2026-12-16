/** Insights' Site searches, and its tab in Settings → Search (story 603). */
import { expect, settle, signIn, test } from './fixtures.ts'

test('a visitor’s search is listed in Insights, and cleared in Settings', async ({ page }) => {
  await signIn(page)
  const api = '/crombolo/crombolo/api/site-searches'
  const word = `zebra${Math.random().toString(36).replace(/\d/g, '').slice(2, 7)}`
  expect((await page.request.get(`/umbraco/delivery/api/v2/search?term=${word}`)).ok()).toBe(true)
  // A phrase waits three seconds for a longer one.
  await page.waitForTimeout(3_500)

  await page.goto('/crombolo/section/insights')
  await settle(page)
  await expect(page.getByRole('heading', { name: 'Site searches' })).toBeVisible()
  await expect(page.getByText(word)).toBeVisible()
  await expect(page.locator('crombolo-insights-tree uui-menu-item[active]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Found nothing' }).click()
  await expect(page.getByText(word)).toBeVisible()
  await page.getByLabel('Filter').first().fill('nothing like it')
  await expect(page.getByText('No searches match.')).toBeVisible()

  await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/site-searches')
  await settle(page)
  await expect(page.getByText('Count what visitors search for')).toBeVisible()
  const tab = (path: string) => page.locator(`crombolo-search-tool uui-tab[href$="/${path}"]`)
  await expect(tab('site-searches')).toHaveAttribute('active', '')
  await expect(tab('settings')).not.toHaveAttribute('active')
  const save = page.locator('crombolo-site-searches-settings uui-button[label="Save"]')
  await expect(save).toHaveAttribute('disabled', '')
  await page.getByLabel('Months to keep them').first().fill('6')
  await expect(save).not.toHaveAttribute('disabled')
  await save.click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await page.getByRole('button', { name: 'Use the default' }).click()
  await expect(page.getByRole('button', { name: 'Use the default' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await page
    .locator('umb-confirm-modal')
    .getByRole('button', { name: 'Clear', exact: true })
    .click()
  await expect(page.getByText('Cleared.')).toBeVisible()
  expect((await (await page.request.get(api)).json()).total).toBe(0)

  await tab('indexes').click()
  await expect(tab('indexes')).toHaveAttribute('active', '')
})
