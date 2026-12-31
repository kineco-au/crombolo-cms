/**
 * Site search's switches in a content type (story 588): a property's and the type's, each
 * saved and read back, and reloading it from Settings → Search.
 */
import { expect, settle, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const STATE = '/crombolo/crombolo/api/site-search'

interface TypeBody {
  siteSearch: boolean
  properties: Array<{ alias: string; siteSearch: string | false }>
}

test('a property and a type are left out of site search from the type editor', async ({ page }) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const key = crypto.randomUUID()
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const from = types.items.find((t) => t.name === 'Home Page')?.id
  const body = await (await page.request.get(`${API}/document-type/${from}`)).json()
  const [first] = body.properties
  const suffix = Math.random().toString(36).slice(2, 7)
  const created = await page.request.post(`${API}/document-type`, {
    headers,
    data: {
      ...body,
      id: key,
      alias: `searched${suffix}`,
      name: `Searched ${suffix}`,
      compositions: [],
      allowedDocumentTypes: [],
      allowedTemplates: [],
      defaultTemplate: null,
      containers: [],
      properties: [
        { ...first, id: crypto.randomUUID(), container: null, alias: 'words', name: 'Words' },
      ],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const read = async () =>
    (await (await page.request.get(`${API}/document-type/${key}`, { headers })).json()) as TypeBody
  expect(await read()).toMatchObject({ siteSearch: true, properties: [{ siteSearch: 'normal' }] })

  await page.goto(`/crombolo/section/content/structure/workspace/document-type/edit/${key}`)
  await settle(page)
  const property = page.locator('umb-content-type-design-editor-property').first()
  await property
    .getByRole('link', { name: /Words|Edit/ })
    .first()
    .click()
  const settings = page.locator('umb-property-type-workspace-view-settings')
  const searched = settings.locator('uui-toggle[label="Visitors can search this property"]')
  await expect(searched).toHaveJSProperty('checked', true)
  await searched.click()
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await expect(settings).toHaveCount(0)

  await page.getByRole('tab', { name: 'Settings' }).click()
  const pages = page
    .locator('umb-document-type-workspace-view-settings')
    .locator('uui-toggle[label="Site search"]')
  await expect(pages).toHaveJSProperty('checked', true)
  await pages.click()
  await page.locator('umb-workspace-footer').getByRole('button', { name: 'Save' }).click()
  await expect.poll(read).toMatchObject({ siteSearch: false, properties: [{ siteSearch: false }] })
})

test('Search reloads site search and shows its progress, and Caching has none of it', async ({
  page,
}) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const id = crypto.randomUUID()
  const made = await page.request.post(`${API}/document`, {
    data: {
      id,
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      parent: null,
      template: null,
      values: [{ alias: 'title', value: 'Found by search', culture: null, segment: null }],
      variants: [{ culture: null, segment: null, name: 'Found by search' }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const live = await page.request.put(`${API}/document/${id}/publish`, {
    data: { publishSchedules: [] },
  })
  expect(live.status(), await live.text()).toBe(200)
  await expect
    .poll(async () => (await (await page.request.get(STATE)).json()).pages, { timeout: 30_000 })
    .toBeGreaterThan(0)

  await page.goto('/crombolo/section/settings/dashboard/search')
  await settle(page)
  const box = page.locator('crombolo-site-search-status')
  await expect(box).toContainText('Ready')
  const before = await box.locator('.line').innerText()
  expect(before).toMatch(/^[1-9][\d,]* pages? can be found$/)
  const reloaded = page.waitForResponse(
    (r) => r.url().endsWith('/crombolo/api/site-search') && r.request().method() === 'POST',
  )
  await box.locator('uui-button[label="Reload"]').click()
  expect((await reloaded).status()).toBe(200)
  await expect(box).toContainText('Ready', { timeout: 60_000 })
  await expect(box.locator('.line')).toHaveText(before)
  await expect(box.locator('uui-button[label="Reload"]')).not.toHaveAttribute('disabled')

  await page.goto('/crombolo/section/settings/dashboard/published-status')
  await settle(page)
  await expect(page.locator('uui-box[headline="Memory Cache"]')).toBeVisible()
  await expect(page.locator('uui-box[headline="Site search"]')).toHaveCount(0)
})

test('SEO & sharing is at its old address, the not-found page in Content settings', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/settings')
  await settle(page)
  const form = page.locator('crombolo-seo-dashboard')
  await expect(form).toContainText('Let search engines list this site')
  await expect(form).not.toContainText('Page for addresses that do not exist')

  await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/indexes')
  await expect(page).toHaveURL(/\/dashboard\/search\/indexes/)

  await page.goto('/crombolo/section/settings/dashboard/content-settings')
  await settle(page)
  await expect(
    page.locator(
      'crombolo-not-found-page uui-box[headline="Page for addresses that do not exist"]',
    ),
  ).toBeVisible()
})
