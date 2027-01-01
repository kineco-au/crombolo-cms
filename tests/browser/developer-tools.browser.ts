/**
 * Story 800: Page tools in preview. The switch in the toolbar, the panel's tree of what
 * drew the page, the outline drawn over it, and picking a component from the page.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test('Page tools show what drew a page, outline it, and pick from it', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = unique('Tools')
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

  // Two offers below its text, from a component of their own: in a workspace, away from Main's.
  const changes = unique('Offers')
  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', {
    data: { name: changes },
  })
  expect(opened.ok()).toBe(true)
  const inside = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const offer = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: {
      name: 'tool-offer.tsx',
      parent: { path: '/shared' },
      content: 'export const ToolOffer = ({ title }) => <p>{title} is on offer</p>\n',
    },
  })
  expect(offer.status(), await offer.text()).toBeLessThan(300)
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: {
      content: `import { ToolOffer } from '../shared/tool-offer.tsx'\n${content.replace(
        '</main>',
        '<ToolOffer title="Sourdough" /><ToolOffer title="Rye" /></main>',
      )}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  const frame = page.frameLocator('umb-preview iframe')
  await expect(frame.getByText('Rye is on offer')).toBeVisible({ timeout: 30_000 })

  const tools = page.getByRole('switch', { name: 'Page tools' })
  await expect(tools).toHaveAttribute('aria-checked', 'false', { timeout: 20_000 })
  const across = async () => (await page.locator('umb-preview iframe').boundingBox())?.width ?? 0
  const whole = await across()
  await tools.click()
  await expect(tools).toHaveAttribute('aria-checked', 'true')

  // The panel is beside the page, with what drew it: the two offers one entry.
  const panel = page.getByRole('region', { name: 'Page tools' })
  await panel.getByRole('tab', { name: 'Components' }).click()
  const row = (text: string | RegExp) => panel.getByRole('treeitem').filter({ hasText: text })
  await expect(row('ToolOffer × 2')).toBeVisible({ timeout: 20_000 })
  await expect.poll(across).toBeLessThan(whole)

  // Selected, each is outlined on the page, and the panel says what it is.
  await row('ToolOffer × 2').click()
  await expect(row('ToolOffer × 2')).toHaveAttribute('aria-selected', 'true')
  await expect(panel).toContainText('components/shared/tool-offer.tsx')
  await expect(panel).toContainText('"Sourdough"')
  await expect(panel.getByRole('link', { name: 'Open' })).toHaveAttribute('href', /tool-offer/)
  // The outline is in a closed root of the page's own, so only what holds it is seen from here.
  const drawn = frame.locator('html > div[aria-hidden="true"]')
  await expect(drawn).toHaveCount(1)

  // By the keyboard: opened, then into the list.
  await page.keyboard.press('ArrowRight')
  await expect(row('ToolOffer × 2')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(row('Sourdough')).toHaveAttribute('aria-selected', 'true')

  // Picked from the page: the second offer is selected, and the page's own click does nothing.
  const pick = panel.getByRole('button', { name: 'Pick from page' })
  await pick.click()
  await expect(pick).toHaveAttribute('aria-pressed', 'true')
  const at = await frame.getByText('Rye is on offer').boundingBox()
  expect(at).not.toBeNull()
  await page.mouse.move((at?.x ?? 0) + 10, (at?.y ?? 0) + 8, { steps: 4 })
  await page.mouse.down()
  await page.mouse.up()
  await expect(row('Rye')).toHaveAttribute('aria-selected', 'true')

  // Selecting on hover turns the picker off, and follows the pointer.
  const hover = panel.getByRole('switch', { name: 'Select on hover' })
  await hover.click()
  await expect(pick).toHaveAttribute('aria-pressed', 'false')
  const other = await frame.getByText('Sourdough is on offer').boundingBox()
  await page.mouse.move((other?.x ?? 0) + 10, (other?.y ?? 0) + 8, { steps: 4 })
  await expect(row('Sourdough')).toHaveAttribute('aria-selected', 'true')

  // At the bottom, and kept there and on when the preview is opened again.
  await panel.getByRole('button', { name: 'At the bottom' }).click()
  await expect.poll(across).toBe(whole)
  await page.reload()
  await expect(panel.getByRole('button', { name: 'At the bottom' })).toHaveAttribute(
    'aria-pressed',
    'true',
    { timeout: 30_000 },
  )
  await panel.getByRole('tab', { name: 'Components' }).click()
  await expect(row('ToolOffer × 2')).toBeVisible({ timeout: 20_000 })

  // Closed: the switch is off, and the page is as it was.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
  await expect(panel).toHaveCount(0)
  await expect(frame.getByText('Rye is on offer')).toBeVisible({ timeout: 20_000 })
  await expect(frame.locator('script[src="/crombolo/developer-tools.js"]')).toHaveCount(0)
})
