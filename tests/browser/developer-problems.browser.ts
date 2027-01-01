/**
 * Story 806: a page's problems in Page tools: a block with no component and a dictionary
 * item with no words, in a workspace of the test's own; each by its component, and outlined.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

test('Page tools list a page’s problems, and outline each', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Problems ${Math.random().toString(36).slice(2, 7)}`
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
  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(opened.ok()).toBe(true)
  const inside = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  const parts = `import { Blocks as Parts, usePage as useThis } from '@crombolo/crombolo'
const openingHours = { contentKey: 'h1', settings: null, content: { key: 'h1', contentType: { alias: 'openingHours', key: 'o1' }, properties: [] } }
const Legal = () => <small>Legal: {useThis().dictionary('legal.not-there')}</small>
`
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: {
      content: `${parts}${content.replace('</main>', '<Parts items={[openingHours]} /><Legal /></main>')}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  const frame = page.frameLocator('umb-preview iframe')
  await expect(frame.getByText('Legal:')).toBeVisible({ timeout: 30_000 })
  const tools = page.getByRole('switch', { name: 'Page tools' })
  await expect(tools).toBeVisible({ timeout: 20_000 })
  await tools.click()

  const panel = page.getByRole('region', { name: 'Page tools' })
  const tab = panel.getByRole('tab', { name: /^Problems/ })
  await expect(tab).toContainText('2', { timeout: 20_000 })
  await tab.click()
  await expect(panel.getByRole('heading')).toHaveText([/^Missing components$/, /^No words in /])
  const rows = panel.getByRole('listitem')
  await expect(rows.nth(0)).toContainText(`A block on ${name}`)
  await expect(rows.nth(0).getByRole('link', { name: 'homePage' })).toHaveAttribute(
    'href',
    /homePage/,
  )
  await expect(rows.nth(1)).toContainText('Legal')
  // The workspace's own code is not what the site's type check reads.
  await expect(panel.getByText('Types were not checked.')).toBeVisible()

  const missing = rows.nth(0).getByRole('button', { name: 'openingHours has no component' })
  await missing.click()
  await expect(missing).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('tab', { name: 'Components' }).click()
  await expect(panel.getByRole('treeitem', { selected: true })).toContainText('openingHours')

  // Off again, as the choice is kept for whoever signs in next.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
})
