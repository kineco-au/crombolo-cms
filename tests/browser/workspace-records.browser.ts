/**
 * Story 734: a workspace's page has Changes and Temporary records as tabs, each with its count,
 * the address holding the tab. Temporary records lists what the person's visit to its site
 * kept, a toggle per kind hiding its records, and Clear asks, then destroys them.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const SHOP = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export const sell = interceptable(async (form, { site }) => {
  const member = await site().members.register({ email: String(form.get('email')), name: 'Ada Lovelace' })
  const page = await site().content.update(String(form.get('key')), { values: { title: 'Sold' } })
  return ok(member.isOk() && page.isOk() ? 'done' : 'refused')
})
`

test('a workspace’s page: Changes and Temporary records, as tabs the address holds', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Records ${Math.random().toString(36).slice(2, 7)}`
  const homeType = types.items.find((t) => t.name === 'Home Page')?.id
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: homeType },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'For sale' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  const path = new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname

  const workspaceName = `Shop ${name}`
  const made = await page.request.post(WORKSPACES, { data: { name: workspaceName } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const withForm = `import * as shop from '../actions/shop.ts'
${template.content.replace(
  '<main>',
  `<main><form action={shop.sell}><input type="hidden" name="key" value={model.key} /><label>Your e-mail <input name="email" /></label><button>Buy</button></form>`,
)}`
  const shop = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: { name: 'shop.ts', parent: { path: '/actions' }, content: SHOP },
  })
  expect(shop.status(), await shop.text()).toBe(201)
  const saved = await page.request.put(partial('/content-types/homePage.tsx'), {
    headers: inside,
    data: { content: withForm },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const offers = await page.request.post(`${API}/document`, {
    headers: inside,
    data: {
      documentType: { id: homeType },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Offers' }],
      variants: [{ culture: null, segment: null, name: `${name} offers` }],
    },
  })
  expect(offers.status(), await offers.text()).toBe(201)

  // The tester's visit registers a member and changes the page, kept for them alone.
  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  await expect(page.getByRole('heading', { name: 'For sale' })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('Your e-mail').fill('ada@example.test')
  await page.getByRole('button', { name: 'Buy' }).click()
  await expect(page.getByRole('heading', { name: 'Sold' })).toBeVisible({ timeout: 20_000 })

  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}`)
  const detail = page.locator('crombolo-workspaces-page')
  await expect(detail.locator('input.title')).toHaveValue(workspaceName, { timeout: 20_000 })
  const changesTab = detail.locator('uui-tab', { hasText: 'Changes' })
  const recordsTab = detail.locator('uui-tab', { hasText: 'Temporary records' })
  await expect(changesTab).toHaveAttribute('active', '')
  await expect(changesTab.locator('.tab-count')).toHaveText('1')
  await expect(recordsTab.locator('.tab-count')).toHaveText('2')
  const changes = detail.getByRole('tabpanel', { name: 'Changes' })
  await expect(changes.locator('li', { hasText: `${name} offers` })).toContainText('Undo change')
  await expect(changes).not.toContainText('Ada Lovelace')

  await recordsTab.click()
  await expect(page).toHaveURL(/[?&]tab=records/)
  const panel = detail.getByRole('tabpanel', { name: 'Temporary records' })
  await expect(panel.locator('li', { hasText: 'Ada Lovelace' })).toContainText(
    'Member, ada@example.test',
  )
  await expect(panel.locator('li', { hasText: name })).toContainText('Page, changed')
  const members = panel.getByRole('button', { name: /^Members/ })
  const pages = panel.getByRole('button', { name: /^Pages/ })
  await expect(members).toHaveAttribute('aria-pressed', 'true')
  await expect(members.locator('.count')).toHaveText('1')
  await expect(pages.locator('.count')).toHaveText('1')
  await pages.click()
  await expect(pages).toHaveAttribute('aria-pressed', 'false')
  await expect(panel.locator('li', { hasText: name })).toHaveCount(0)
  await expect(panel.locator('li', { hasText: 'Ada Lovelace' })).toBeVisible()
  await pages.click()
  await expect(panel.locator('li', { hasText: name })).toBeVisible()

  // A reload, Back and Forward return to the tab the address holds.
  await page.reload()
  await expect(detail.getByRole('tabpanel', { name: 'Temporary records' })).toBeVisible({
    timeout: 20_000,
  })
  await page.goBack()
  await expect(detail.getByRole('tabpanel', { name: 'Changes' })).toBeVisible()
  await page.goForward()
  await expect(detail.getByRole('tabpanel', { name: 'Temporary records' })).toBeVisible()

  // Clear asks, and cancelled, nothing goes; confirmed, they all go.
  const clear = panel.getByRole('button', { name: 'Clear' })
  await clear.click()
  const asked = page.locator('umb-confirm-modal')
  await expect(asked.locator('uui-dialog-layout h3')).toHaveText('Clear temporary records?')
  await asked.locator('#cancel').click()
  await expect(panel.locator('li')).toHaveCount(2)
  await clear.click()
  await asked.locator('#confirm').click()
  await expect(panel).toContainText('None yet.')
  await expect(recordsTab.locator('.tab-count')).toHaveText('0')
  const left = (await (await page.request.get(`${WORKSPACES}/${workspace}/records`)).json()) as {
    total: number
  }
  expect(left.total).toBe(0)
})
