/**
 * Story 824 in a real browser: on a site whose host installs, the Marketplace's card follows an
 * install through a reload, a host that stops answering is given up on, a failure says why as
 * text, and Installed removes it; on a phone nothing goes sideways.
 */
import type { Page } from '@playwright/test'
import { expect, HOST_SITE_SWITCH, HOST_SITE_URL, signIn, test } from './fixtures.ts'

test.use({ baseURL: HOST_SITE_URL })

const EXTENSIONS = '/crombolo/section/settings/dashboard/extensions'
const card = (page: Page) =>
  page.locator('crombolo-bundles-marketplace uui-box').filter({ hasText: '@acme/shop' })
const job = (page: Page) => page.getByTestId('extension-job')
const hostDoes = async (page: Page, mode: string) =>
  expect((await page.request.post(`${HOST_SITE_SWITCH}/${mode}`)).status()).toBe(204)
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

async function install(page: Page) {
  // Once to see where it was built, once more to be asked what it may do.
  await card(page).getByRole('button', { name: 'Install', exact: true }).click()
  await expect(card(page).getByRole('button', { name: 'Cancel' })).toBeVisible()
  await card(page).getByRole('button', { name: 'Install', exact: true }).click()
  await card(page).locator('uui-checkbox').click()
  await card(page).getByRole('button', { name: 'Grant and install' }).click()
}

test('the Marketplace installs, gives up and removes through the host', async ({
  page,
  diagnostics,
}) => {
  test.setTimeout(180_000)
  // An install that asks for consent is answered 400.
  diagnostics.allowed.push('400')
  await expect
    .poll(async () => (await page.request.get('/crombolo').catch(() => null))?.status() ?? 0, {
      timeout: 90_000,
    })
    .toBeGreaterThan(0)
  await hostDoes(page, 'working')
  await signIn(page)
  await page.goto(`${EXTENSIONS}/marketplace`)
  await expect(card(page)).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('crombolo-bundles-marketplace')).not.toContainText('bun add')

  await install(page)
  await expect(job(page)).toContainText('Installing')
  await expect(job(page)).toContainText('Copying files to 3 servers')
  await page.reload()
  await expect(job(page)).toContainText('Installing', { timeout: 30_000 })
  await expect(card(page).getByRole('button', { name: 'Give up' })).toHaveCount(0)

  // Silent: said without a reload, and given up on.
  await hostDoes(page, 'silent')
  await expect(job(page)).toContainText('No answer since', { timeout: 30_000 })
  await card(page).getByRole('button', { name: 'Give up' }).click()
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText('Give up on installing Shop?')
  await dialog.getByRole('button', { name: 'Give up' }).click()
  await expect(job(page)).toContainText('Not installed')

  await hostDoes(page, 'failing')
  await install(page)
  await expect(job(page)).toContainText('Server 2 has <b>no</b> space left.', { timeout: 30_000 })

  await hostDoes(page, 'done')
  await install(page)
  await expect(card(page)).toContainText('Installed 1.0.0', { timeout: 30_000 })
  await expect(job(page)).toHaveCount(0)

  // On a phone the cards, the list and its details are in one column.
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await sideways(page)).toBe(0)
  await page.goto(`${EXTENSIONS}/installed`)
  const installed = page.locator('crombolo-bundles-installed')
  await expect(installed.locator('uui-ref-node[name="Shop"]')).toContainText('On', {
    timeout: 30_000,
  })
  expect(await sideways(page)).toBe(0)

  await hostDoes(page, 'failing')
  const remove = async () => {
    await installed.getByRole('button', { name: 'Uninstall' }).click()
    await installed.getByRole('button', { name: 'Remove', exact: true }).click()
  }
  await remove()
  await expect(job(page)).toContainText('Not removed', { timeout: 30_000 })
  await installed.getByRole('button', { name: 'Enable' }).click()
  await expect(job(page)).toHaveCount(0)

  await hostDoes(page, 'done')
  await remove()
  await expect(installed).toContainText('Shop was removed. Its data was kept.', {
    timeout: 30_000,
  })
})
