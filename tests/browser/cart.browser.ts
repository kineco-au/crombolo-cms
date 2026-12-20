/**
 * Story 572: a visitor adds the mug to the cart without leaving the page, sees the
 * count, opens the cart, and its button goes to the shop's checkout.
 */
import { SAMPLE_CHECKOUT } from '@crombolo/commerce-sample'
import { CART_SITE_URL, expect, test } from './fixtures.ts'

test('adds to the cart, shows the count, and the cart goes to the checkout', async ({
  page,
  request,
}) => {
  // The suite's server is ready when its main site is; the cart site starts after it.
  await expect
    .poll(
      () =>
        request.get(`${CART_SITE_URL}/`).then(
          (r) => r.status(),
          () => 0,
        ),
      {
        timeout: 30_000,
      },
    )
    .toBe(200)
  await page.goto(`${CART_SITE_URL}/`)
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.locator('.add-to-cart-note')).toHaveText('Added')
  await expect(page.locator('.cart-link-count')).toHaveText('1')
  await page.locator('a.cart-link').click()
  await expect(page.getByRole('heading', { name: 'Cart' })).toBeVisible()
  await expect(page.getByText('Ceramic mug (Sand)')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check out' })).toHaveAttribute(
    'href',
    new RegExp(`^${SAMPLE_CHECKOUT.replaceAll('.', '\\.')}`),
  )
})
