/**
 * Story 807: what a page's head says, in Page tools: what is missing from it first, then
 * what is there with the component that wrote it.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'

test('Page tools say what a page’s head holds and what is missing', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Head ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  expect((await page.request.get(`${API}/document/${key}/preview-url`)).status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)

  const tools = page.getByRole('switch', { name: 'Page tools' })
  await expect(tools).toBeVisible({ timeout: 30_000 })
  await tools.click()
  const panel = page.getByRole('region', { name: 'Page tools' })
  await panel.getByRole('tab', { name: 'Head' }).click()

  await expect(panel.getByRole('heading')).toHaveText(['Missing', 'In the head'], {
    timeout: 20_000,
  })
  await expect(panel.getByRole('listitem').filter({ hasText: /^\s*Description/ })).toBeVisible()
  await expect(panel.getByRole('listitem').filter({ hasText: /^\s*Canonical/ })).toContainText(
    name.toLowerCase().replace(' ', '-'),
  )
  const title = panel.getByRole('listitem').filter({ hasText: /^\s*Title/ })
  await expect(title).toContainText('homePage')
  await expect(title.getByRole('link')).toHaveAttribute('href', /homePage/)

  // Off again, as the choice is kept for whoever signs in next.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
})
