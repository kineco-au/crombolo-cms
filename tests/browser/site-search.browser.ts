/**
 * Site search's switches in a content type (story 588): a property's and the type's, each
 * saved and read back, and the box in Settings → Caching that empties the index.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

interface TypeBody {
  siteSearch: boolean
  properties: Array<{ alias: string; siteSearch: string | false }>
}

test('a property and a type are left out of site search from the type editor', async ({ page }) => {
  await signIn(page)
  const key = crypto.randomUUID()
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const from = types.items.find((t) => t.name === 'Home Page')?.id
  const body = await (await page.request.get(`${API}/document-type/${from}`)).json()
  const [first] = body.properties
  const suffix = Math.random().toString(36).slice(2, 7)
  const created = await page.request.post(`${API}/document-type`, {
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
    (await (await page.request.get(`${API}/document-type/${key}`)).json()) as TypeBody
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

test('Caching shows how many pages can be found, and clears site search', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/published-status')
  await settle(page)
  const box = page
    .locator('umb-dashboard-published-status')
    .locator('uui-box[headline="Site search"]')
  await expect(box).toContainText(/\d+ pages? can be found\./)
  const before = /(\d+) page/.exec((await box.textContent()) ?? '')?.[1]
  await box.locator('uui-button').click()
  const cleared = page.waitForResponse(
    (r) => r.url().endsWith('/crombolo/api/site-search') && r.request().method() === 'DELETE',
  )
  await page.locator('umb-confirm-modal').locator('uui-button[label="Clear site search"]').click()
  expect((await cleared).status()).toBe(200)
  await expect(box.locator('uui-button')).toHaveJSProperty('state', 'success')
  // It fills again by itself, and the box follows.
  await expect(box).toContainText(`${before} page`, { timeout: 60_000 })
})
