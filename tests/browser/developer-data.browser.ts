/**
 * Story 801: Page tools' Data. The page's values with where each came from, what else its
 * render read, and a component selected in the tree that is no block leaving them shown.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test('Page tools show the values a page was given and what it read', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = unique('Data')
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: `${name} title` }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string

  // Its template asks for a dictionary item there is none of: in a workspace, away from Main's.
  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', {
    data: { name: unique('Words') },
  })
  expect(opened.ok()).toBe(true)
  const inside = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const part = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: {
      name: 'tool-words.tsx',
      parent: { path: '/shared' },
      content:
        "import { usePage } from '@crombolo/crombolo'\nexport const ToolWords = () => <p>Legal: {usePage().dictionary('footer.legal')}</p>\n",
    },
  })
  expect(part.status(), await part.text()).toBeLessThan(300)
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: {
      content: `import { ToolWords } from '../shared/tool-words.tsx'\n${content.replace('</main>', '<ToolWords /></main>')}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  await expect(page.frameLocator('umb-preview iframe').getByText('Legal:')).toBeVisible({
    timeout: 30_000,
  })
  const tools = page.getByRole('switch', { name: 'Page tools' })
  await expect(tools).toHaveAttribute('aria-checked', 'false', { timeout: 20_000 })
  await tools.click()

  const panel = page.getByRole('region', { name: 'Page tools' })
  await panel.getByRole('tab', { name: 'Components' }).click()
  const row = (text: string) => panel.getByRole('treeitem').filter({ hasText: text })
  await expect(row('ToolWords')).toBeVisible({ timeout: 20_000 })
  await panel.getByRole('tab', { name: 'Data' }).click()

  const values = panel.getByRole('list', { name: `${name} · Home Page` })
  const title = values.getByRole('listitem').filter({ hasText: `${name} title` })
  await expect(title).toContainText('All languages')
  await expect(panel.getByRole('tabpanel')).toContainText('Signed out')
  const words = panel.getByRole('list', { name: 'Dictionary' })
  const legal = words.getByRole('listitem').filter({ hasText: 'footer.legal' })
  await expect(legal).toContainText('Nothing')
  await expect(legal).toContainText('No words in English')

  // A component that is no block leaves the page's values shown.
  await panel.getByRole('tab', { name: 'Components' }).click()
  await row('ToolWords').click()
  await panel.getByRole('tab', { name: 'Data' }).click()
  await expect(title).toBeVisible()

  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
})
