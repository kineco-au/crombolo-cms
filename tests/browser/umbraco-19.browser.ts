/**
 * Story 277: what came with Umbraco 19's back office. The Search indexes screen, what a
 * group may do with shared fields and blueprints, and blueprints' place in the Library.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('Search indexes lists each index, searches one and shows what is stored', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/search/indexes')
  await settle(page)
  for (const name of ['InternalIndex', 'MembersIndex', 'SiteSearchIndex'])
    await expect(page.getByText(name).first()).toBeVisible()

  const name = `Lighthouse ${Math.random().toString(36).slice(2, 7)}`
  const types = await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t: { name: string }) => t.name === 'Home Page').id },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)

  await page.getByText('InternalIndex').first().click()
  const box = page.locator('umb-search-index-search-box')
  await expect(async () => {
    await box.locator('uui-input input').fill(name)
    await box.getByRole('button', { name: 'Search' }).click()
    await expect(box.locator('umb-table').getByText(name)).toBeVisible({ timeout: 2000 })
  }).toPass()

  await box.locator('umb-table umb-entity-actions-table-column-view').first().click()
  const stored = page.locator('uui-modal-sidebar, uui-modal-dialog').last()
  await expect(stored).toContainText('nodeName')
  await expect(stored).toContainText(name)
})

test('a group is given a blueprint folder and kept from shared fields', async ({ page }) => {
  await signIn(page)
  const suffix = Math.random().toString(36).slice(2, 7)
  const folder = await page.request.post(`${API}/document-blueprint/folder`, {
    data: { name: `Campaigns ${suffix}`, parent: null },
  })
  expect(folder.status()).toBe(201)
  const made = await page.request.post(`${API}/user-group`, {
    data: {
      name: `Marketing ${suffix}`,
      alias: `marketing${suffix}`,
      description: null,
      icon: null,
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Library'],
      languages: [],
      hasAccessToAllLanguages: true,
      hasAccessToInvariantForVariant: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      documentBlueprintRootAccess: false,
      documentBlueprintStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const group = made.headers()['umb-generated-resource'] as string
  await page.goto(`/crombolo/section/settings/users/workspace/user-group/edit/${group}`)
  await settle(page)
  await page.locator('uui-toggle').filter({ hasText: 'Fields every language shares' }).click()
  await page.locator('umb-input-document-blueprint').getByRole('link', { name: 'Choose' }).click()
  const dialog = page.locator('uui-modal-sidebar').last()
  await dialog.getByText(`Campaigns ${suffix}`).click()
  await dialog.getByRole('button', { name: 'Choose', exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(async () => {
      const saved = await (await page.request.get(`${API}/user-group/${group}`)).json()
      return [saved.hasAccessToInvariantForVariant, saved.documentBlueprintStartNode]
    })
    .toEqual([false, { id: folder.headers()['umb-generated-resource'] }])
})

test('blueprints are in the Library, and their old address goes there', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/workspace/document-blueprint-root')
  await expect(page).toHaveURL(/\/section\/content\/library\/workspace\/document-blueprint-root/)
  await settle(page)
  await expect(
    page.locator('umb-section-sidebar, umb-section-main').getByText('Document Blueprints').first(),
  ).toBeVisible()
})

test('the Library’s two sections fold, its blueprints folded at first', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/library')
  const section = (alias: string) =>
    page.locator('umb-section-sidebar-menu-with-entity-actions').filter({
      has: page.locator(`[data-mark="section-sidebar-app:${alias}"]`),
    })
  const items = section('Umb.SidebarMenu.Element')
  const blueprints = section('Umb.SidebarMenu.DocumentBlueprint')
  const toggle = (of: typeof items) => of.locator('#toggle')
  await expect(toggle(items)).toHaveAttribute('aria-expanded', 'true', { timeout: 30_000 })
  await expect(toggle(blueprints)).toHaveAttribute('aria-expanded', 'false')
  await expect(blueprints.locator('umb-extension-slot').first()).toBeHidden()
  // The open list takes the height there is, the folded one at the foot.
  const foot = async (of: typeof items) => {
    const box = await of.boundingBox()
    return box && Math.round(box.y + box.height)
  }
  expect(await foot(blueprints)).toBe(
    await foot(page.locator('umb-section-sidebar') as typeof items),
  )
  await toggle(blueprints).click()
  await expect(toggle(blueprints)).toHaveAttribute('aria-expanded', 'true')
  await toggle(items).click()
  await expect(items.locator('umb-extension-slot').first()).toBeHidden()
})
