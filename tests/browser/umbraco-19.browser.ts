/**
 * Story 277: what came with Umbraco 19's back office. The Search indexes screen, what a
 * group may do with shared fields and blueprints, and blueprints' place in the Library.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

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

for (const { place, open, folded } of [
  {
    place: 'library',
    open: 'Umb.SidebarMenu.Element',
    folded: 'Umb.SidebarMenu.DocumentBlueprint',
  },
  {
    place: 'translation',
    open: 'Umb.SidebarMenu.Translation',
    folded: 'Umb.SidebarMenu.Translation.Languages',
  },
])
  test(`the side of ${place} is two panels, the second folded at first`, async ({ page }) => {
    await signIn(page)
    await page.goto(`/crombolo/section/content/${place}`)
    const section = (alias: string) =>
      page.locator('umb-section-sidebar-menu-with-entity-actions').filter({
        has: page.locator(`[data-mark="section-sidebar-app:${alias}"]`),
      })
    const first = section(open)
    const second = section(folded)
    const toggle = (of: typeof first) => of.locator('#toggle')
    await expect(toggle(first)).toHaveAttribute('aria-expanded', 'true', { timeout: 30_000 })
    await expect(toggle(second)).toHaveAttribute('aria-expanded', 'false')
    await expect(second.locator('umb-extension-slot').first()).toBeHidden()
    // The open list takes the height there is, the folded one at the foot.
    const foot = async (of: typeof first) => {
      const box = await of.boundingBox()
      return box && Math.round(box.y + box.height)
    }
    expect(await foot(second)).toBe(await foot(page.locator('umb-section-sidebar')))
    // A heading's words keep their place in its panel, open or folded.
    const words = async (of: typeof first) => {
      const [panel, box] = [await of.boundingBox(), await toggle(of).boundingBox()]
      return panel && box && [box.x - panel.x, box.y - panel.y, box.height].map(Math.round)
    }
    const before = await words(second)
    await toggle(second).click()
    await expect(toggle(second)).toHaveAttribute('aria-expanded', 'true')
    expect(await words(second)).toEqual(before)
    const opened = await words(first)
    await toggle(first).click()
    await expect(first.locator('umb-extension-slot').first()).toBeHidden()
    expect(await words(first)).toEqual(opened)
  })
