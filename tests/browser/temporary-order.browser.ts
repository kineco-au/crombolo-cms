/**
 * Story 738: a cart filled and checked out on a workspace's site shows a temporary order, with
 * the card listing it, and the shop's checkout is never reached; it is among the workspace's
 * temporary records.
 */
import { SAMPLE_CHECKOUT } from '@crombolo/commerce-sample'
import { BROWSER_ADMIN, CART_SITE_URL, expect, test } from './fixtures.ts'

const WORKSPACES = `${CART_SITE_URL}/crombolo/crombolo/api/workspaces`

test('checking out on a workspace’s site shows a temporary order, never the shop’s checkout', async ({
  page,
  request,
}) => {
  const reached: string[] = []
  page.on('request', (asked) => {
    if (asked.url().startsWith(SAMPLE_CHECKOUT)) reached.push(asked.url())
  })
  // The suite's server is ready when its main site is; the cart site starts after it.
  await expect
    .poll(
      () =>
        request.get(`${CART_SITE_URL}/`).then(
          (r) => r.status(),
          () => 0,
        ),
      { timeout: 30_000 },
    )
    .toBe(200)
  await page.goto(`${CART_SITE_URL}/crombolo`)
  await page.locator('input[name="username"]').fill(BROWSER_ADMIN.login)
  await page.locator('input[name="password"]').fill(BROWSER_ADMIN.password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })

  const name = `Checkout ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok(), await made.text()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, {
    data: { path: '/' },
  })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)

  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.locator('.cart-link-count')).toHaveText('1')
  await page.locator('a.cart-link').click()
  await page.getByLabel('Discount code').fill('SAMPLE10')
  await page.getByRole('button', { name: 'Apply' }).click()
  await page.getByRole('link', { name: 'Check out' }).click()

  await expect(page.getByRole('heading', { name: 'Order not placed' })).toBeVisible()
  await expect(page.getByText('Temporary order', { exact: true })).toBeVisible()
  await expect(page.getByText('Nothing was paid and the shop was not told.')).toBeVisible()
  await expect(page.getByRole('row', { name: /Ceramic mug, Sand/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Discount SAMPLE10/ })).toContainText('−')
  const card = page.getByRole('dialog', { name: 'Intercepted, not performed' })
  await expect(card.getByText('Place an order')).toBeVisible()
  await expect(card.getByText(/^1 item, /)).toBeVisible()
  const order = page.url()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Order not placed' })).toBeVisible()
  expect(page.url()).toBe(order)
  await expect(card).toHaveCount(0)

  await page.getByRole('link', { name: 'Back to the shop' }).click()
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeVisible()
  await page.locator('a.cart-link').click()
  await expect(page.getByText('Your cart is empty.')).toBeVisible()
  expect(reached).toEqual([])

  const records = (await (
    await page.request.get(`${WORKSPACES}/${workspace}/records?kind=order`)
  ).json()) as { total: number; items: Array<{ name: string }> }
  expect(records.total).toBe(1)
  expect(records.items[0]?.name).toMatch(/^1 item, /)
})
