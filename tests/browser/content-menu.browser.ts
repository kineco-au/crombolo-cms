/**
 * Stories 289, 385 and 419: the menu under Content, which keeps Content's tab marked
 * across Pages, Media, Library, Translation, Structure and Code, each at its address
 * under Content: what a workspace holds. The Inbox is a section of its own, with a tab
 * (workflow-section.browser.ts). And the tree beside forms and workflows, with folders.
 */
import type { Page } from '@playwright/test'
import { expect, goToSection, openSharedCode, settle, signIn, test } from './fixtures.ts'

const strip = (page: Page) => page.locator('crombolo-content-strip')
const marked = (page: Page) => page.locator('umb-backoffice-header-sections uui-tab[active]')

test('the menu opens each place, with Site marked throughout', async ({ page, diagnostics }) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
    // Logged, not thrown: a page left as it opens, as in the test below.
    'Context request was cancelled, host was disconnected',
  )
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  for (const [label, address] of [
    ['Media', /\/section\/content\/media$/],
    ['Library', /\/section\/content\/library/],
    ['Translation', /\/section\/content\/translation/],
    ['Components', /\/section\/content\/structure$/],
    ['Content', /\/section\/content/],
  ] as const) {
    await strip(page).getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(address)
    await expect(strip(page).getByRole('link', { name: label })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // The section is labelled Site; Content is its tree, one of the places beneath it.
    await expect(marked(page)).toHaveAttribute('label', 'Site')
    // A section with no tabs once drew the word false where they would be.
    await expect(page.getByText('false', { exact: true })).toHaveCount(0)
  }
})

test('each place has no tab of its own, and its old address opens it where it is now', async ({
  page,
}) => {
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  const tabs = page.locator('umb-backoffice-header-sections uui-tab')
  for (const place of ['Media', 'Library', 'Translation', 'Forms', 'Components', 'Code'])
    await expect(tabs.filter({ hasText: place })).toHaveCount(0)
  for (const [old, now] of [
    ['/crombolo/section/media', /\/section\/content\/media(\/collection)?$/],
    ['/crombolo/section/library', /\/section\/content\/library/],
    ['/crombolo/section/translation', /\/section\/content\/translation/],
    ['/crombolo/section/content/approvals', /\/section\/inbox/],
    // Approvals is the Inbox (story 595), its screens and query kept.
    ['/crombolo/section/approvals', /\/section\/inbox/],
    [
      '/crombolo/section/approvals/view/entries?review=1',
      /\/section\/inbox\/view\/items\?kind=entry$/,
    ],
    // The Forms place is retired (story 542): its entries are in the Inbox.
    ['/crombolo/section/content/forms/view/entries', /\/view\/items\?kind=entry$/],
    ['/crombolo/section/settings/structure', /\/section\/content\/structure$/],
    // Code is a row of Components (story 524): its addresses open there.
    ['/crombolo/section/settings/code', /\/section\/content\/structure$/],
    ['/crombolo/section/content/code', /\/section\/content\/structure$/],
    [
      '/crombolo/section/content/code/workspace/stylesheet/create/parent/stylesheet-root/null',
      /\/section\/content\/structure\/workspace\/stylesheet\/create\/parent\/stylesheet-root\/null$/,
    ],
    ['/crombolo/section/settings/workflows', /\/section\/content\/structure\/workflows$/],
  ] as const) {
    await page.goto(old)
    await expect(page).toHaveURL(now)
  }
})

test('the menu is a row under the header, gone from Home and the sidebar', async ({ page }) => {
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  const header = await page.locator('umb-backoffice-header #appHeader').boundingBox()
  const row = await strip(page).locator('nav').boundingBox()
  expect(row?.y).toBe((header?.y ?? 0) + (header?.height ?? 0))
  await expect(page.locator('umb-section-sidebar crombolo-content-strip')).toHaveCount(0)
  await page.locator('umb-backoffice-header-logo').click()
  await expect(strip(page).locator('nav')).toHaveCount(0)
})

test('leaving a page while it opens throws nothing', async ({ page, diagnostics }) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
    // Logged, not thrown: a part of the page asked for something as it was taken away.
    'Context request was cancelled, host was disconnected',
  )
  await signIn(page)
  for (let i = 0; i < 6; i++) {
    await goToSection(page, 'Content')
    await strip(page).getByRole('link', { name: 'Content' }).click()
    await page.waitForTimeout(40 * i)
    await strip(page).getByRole('link', { name: 'Components' }).click()
    await expect(page).toHaveURL(/structure/)
  }
})

test('Forms is a node in Components, below Content types', async ({ page, diagnostics }) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
  )
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  await expect(strip(page).getByRole('link', { name: 'Forms' })).toHaveCount(0)
  await strip(page).getByRole('link', { name: 'Components' }).click()

  // Its tree sits under Components', and stays beside a form when one opens.
  // A node of Components' own menu, after Data Types; Languages are Translation's (story 419).
  const tree = page.locator('crombolo-definition-tree').first()
  await expect(tree.locator('uui-menu-item[label="Forms"]')).toBeVisible()
  const names = await page
    .locator('umb-section-sidebar uui-menu-item[label]')
    .evaluateAll((items) => items.map((item) => item.getAttribute('label')))
  const at = (label: string) => names.indexOf(label)
  expect(at('Forms')).toBeGreaterThan(at('Data Types'))
  expect(at('Languages')).toBe(-1)
  await tree.getByRole('link', { name: 'Forms', exact: true }).click()
  await expect(page).toHaveURL(/\/section\/content\/structure\/forms$/)
  await expect(tree).toBeVisible()
  await expect(strip(page).getByRole('link', { name: 'Components' })).toHaveAttribute(
    'aria-current',
    'page',
  )

  // Story 522: page types, block types and compositions in one row, closed to begin with.
  const types = page.locator('crombolo-type-tree')
  await expect(types.locator('uui-menu-item[label="Content types"]')).toBeVisible()
  await expect(types.getByRole('heading')).toHaveCount(0)
  await expect(types.locator('uui-menu-item[label="Home Page"]')).toBeHidden()
  await expect(page.getByText('Content Types', { exact: true })).toHaveCount(0)
})

test('a type is reached through the tree, and Content types lists every kind', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  // With nothing chosen, the main area is empty.
  await expect(page.locator('crombolo-settings-tree-start uui-box')).toHaveCount(0)
  const types = page.locator('crombolo-type-tree')
  await types.getByRole('link', { name: 'Content types' }).click()
  await expect(page).toHaveURL(/\/section\/content\/structure\/content-types$/)
  const list = page.locator('crombolo-type-list')
  await expect(list.getByRole('link', { name: 'Home Page' })).toBeVisible()
  await expect(list.getByText('Page type').first()).toBeVisible()
  await expect(list.getByText('Block type').first()).toBeVisible()

  // The row opened with the list: a type is chosen in the tree and opens, saying its kind.
  const home = types.locator('uui-menu-item[label="Home Page"]')
  await expect(home.locator('umb-icon[slot="icon"]')).toHaveAttribute('name', 'icon-document')
  await home.getByRole('link', { name: 'Home Page' }).click()
  await expect(page).toHaveURL(/\/document-type\/edit\//)
  await expect(page.locator('crombolo-type-kind')).toHaveText('Page type')
  await expect(home).toHaveAttribute('active', '')
})

test('a folder is made, holds any kind, and is deleted in the tree', async ({ page }) => {
  const name = `zz${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  const types = page.locator('crombolo-type-tree')
  const root = types.locator('uui-menu-item[label="Content types"]')
  await root.hover()
  await root.getByRole('button', { name: 'Actions for Content types' }).first().click()
  await types.getByText('New folder…', { exact: true }).click()
  await types.getByLabel('Folder name').fill(name)
  await types.getByRole('button', { name: 'Add' }).click()
  const folder = types.locator(`uui-menu-item[label="${name}"]`)
  await expect(folder).toBeVisible()
  await expect(types.locator('section[data-kind]')).toHaveCount(0)
  await folder.hover()
  await folder
    .getByRole('button', { name: `Actions for ${name}` })
    .first()
    .click()
  await types.getByText('Delete', { exact: true }).click()
  await expect(folder).toHaveCount(0)
})

test('Shared code is a row of Components, after Forms, holding the Code tab’s trees (524)', async ({
  page,
}) => {
  await signIn(page)
  await expect(strip(page).getByRole('link', { name: 'Code' })).toHaveCount(0)
  const row = await openSharedCode(page)
  for (const tree of ['Shared components', 'Stylesheets', 'Scripts'])
    await expect(row.getByText(tree, { exact: true }).first()).toBeVisible()
  const sidebar = page.locator('umb-section-sidebar').first()
  const order = await sidebar
    .locator(
      [
        'crombolo-type-tree uui-menu-item[label="Content types"]',
        'uui-menu-item[label="Forms"]',
        'crombolo-shared-code uui-menu-item[label="Shared code"]',
        'crombolo-definition-type-tree > uui-menu-item-list > uui-menu-item',
        'uui-menu-item[label="Workflows"]',
      ].join(', '),
    )
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('label')))
  expect(order).toEqual([
    'Content types',
    'Forms',
    'Shared code',
    'Media types',
    'Data types',
    'Workflows',
  ])

  // A file opened from it keeps the row open.
  await page.goto(
    '/crombolo/section/content/code/workspace/stylesheet/create/parent/stylesheet-root/null',
  )
  await expect(page).toHaveURL(/\/section\/content\/structure\/workspace\/stylesheet\//)
  await expect(page.locator('crombolo-shared-code umb-menu')).toBeVisible()
})

test('media, member and data types are rows, what ships in Built in, a new one made in its folder (525)', async ({
  page,
}) => {
  const name = `zz${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  // Umbraco's own trees are gone.
  for (const old of ['Media Types', 'Member Types', 'Data Types'])
    await expect(page.locator(`uui-menu-item[label="${old}"]`)).toHaveCount(0)
  const media = page.locator('crombolo-definition-type-tree').filter({ hasText: 'Media types' })
  const row = media.locator('uui-menu-item[label="Media types"]')
  await expect(row.locator('.count')).toHaveText(/\d+/)
  await row.getByText('Media types', { exact: true }).click()
  const shipped = media.locator('uui-menu-item[label="Built in"]')
  await expect(shipped).toBeVisible()
  await expect(shipped.locator('uui-menu-item[label="Image"]')).toBeHidden()
  await shipped.getByText('Built in', { exact: true }).click()
  await expect(shipped.locator('uui-menu-item[label="Image"]')).toBeVisible()

  const data = page.locator('crombolo-definition-type-tree').filter({ hasText: 'Data types' })
  const dataRow = data.locator('uui-menu-item[label="Data types"]')
  await dataRow.hover()
  await dataRow.getByRole('button', { name: 'Actions for Data types' }).first().click()
  await data.getByText('New folder…', { exact: true }).locator('visible=true').click()
  await data.getByLabel('Folder name').fill(name)
  await data.getByRole('button', { name: 'Add' }).click()
  const folder = data.locator(`uui-menu-item[label="${name}"]`)
  await expect(folder).toBeVisible()
  const actions = async () => {
    await folder.hover()
    await folder
      .getByRole('button', { name: `Actions for ${name}` })
      .first()
      .click()
  }
  await actions()
  await data.getByText('New data type…', { exact: true }).locator('visible=true').click()
  await expect(page).toHaveURL(
    new RegExp(`/workspace/data-type/create/parent/data-type-root/null\\?folder=${name}$`),
  )

  await page.goto('/crombolo/section/content/structure')
  await data
    .locator('uui-menu-item[label="Data types"]')
    .getByText('Data types', { exact: true })
    .click()
  await actions()
  await data.getByText('Delete', { exact: true }).locator('visible=true').click()
  await expect(folder).toHaveCount(0)
})

test('a new content type asks for its kind first, and opens where it was asked for (523)', async ({
  page,
}) => {
  const name = `zz${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  const types = page.locator('crombolo-type-tree')
  const root = types.locator('uui-menu-item[label="Content types"]')
  await root.hover()
  await root.getByRole('button', { name: 'Actions for Content types' }).first().click()
  await types.getByText('New folder…', { exact: true }).click()
  await types.getByLabel('Folder name').fill(name)
  await types.getByRole('button', { name: 'Add' }).click()
  const folder = types.locator(`uui-menu-item[label="${name}"]`)
  await expect(folder).toBeVisible()

  const ask = async () => {
    await folder.hover()
    await folder
      .getByRole('button', { name: `Actions for ${name}` })
      .first()
      .click()
    await types.getByText('New content type…', { exact: true }).locator('visible=true').click()
    const dialog = page.locator('umb-entity-create-option-action-list-modal')
    await expect(dialog.locator('umb-ref-item')).toHaveCount(3)
    return dialog
  }
  // Closing the dialog makes nothing and goes nowhere.
  const first = await ask()
  await expect(first.getByText('Page type')).toBeVisible()
  await expect(first.getByText('Block type')).toBeVisible()
  await first.getByRole('button', { name: 'Cancel' }).click()
  await expect(first).toHaveCount(0)
  await expect(page).toHaveURL(/\/section\/content\/structure$/)

  const second = await ask()
  await second.getByText('Composition').click()
  await expect(page).toHaveURL(new RegExp(`/document-type/create/.*/composition\\?folder=${name}$`))
  await expect(page.locator('crombolo-type-kind')).toHaveText('Composition')

  await page.goto('/crombolo/section/content/structure/content-types')
  await folder.hover()
  await folder
    .getByRole('button', { name: `Actions for ${name}` })
    .first()
    .click()
  await types.getByText('Delete', { exact: true }).click()
  await expect(folder).toHaveCount(0)
})

test('Forms has no tab of its own in the header, the Inbox has one, and Settings no Build cards', async ({
  page,
}) => {
  await signIn(page)
  const tabs = page.locator('umb-backoffice-header-sections uui-tab')
  await expect(tabs.first()).toBeVisible()
  await expect(tabs.filter({ hasText: 'Forms' })).toHaveCount(0)
  await expect(tabs.filter({ hasText: 'Inbox' })).toHaveCount(1)

  await goToSection(page, 'Settings')
  const landing = page.locator('crombolo-settings-landing')
  await expect(landing.getByRole('heading', { name: 'Site' })).toBeVisible()
  await expect(landing.getByRole('heading', { name: 'Build' })).toHaveCount(0)
  for (const card of [/^Structure/, /^Code/, /^Workflows/])
    await expect(landing.getByRole('link', { name: card })).toHaveCount(0)
})

test('someone with no place of their own under Content is offered Workspaces alone', async ({
  page,
}) => {
  await page.route('**/management/api/v1/user/current', async (route) => {
    const response = await route.fetch()
    const user = await response.json()
    user.allowedSections = ['Umb.Section.Content']
    user.isAdmin = false
    await route.fulfill({ response, json: user })
  })
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  await expect(strip(page).getByRole('link')).toHaveText(['Workspaces'])
})

test('forms sit in folders in the tree, and the root lists every entry', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/forms')
  const tree = page.locator('crombolo-definition-tree')
  await expect(tree.locator('uui-menu-item[label="Forms"]')).toBeVisible()

  // The "…" beside a row, as every tree in the back office has it.
  const folder = `Folder ${Math.random().toString(36).slice(2, 7)}`
  // The "…" shows while its own row is hovered, as in every tree.
  await tree.locator('uui-menu-item[label="Forms"] #menu-item').first().hover()
  await expect(tree.getByRole('button', { name: 'New form' }).first()).toBeVisible()
  await tree.getByRole('button', { name: 'Actions for Forms' }).click()
  await tree.locator('uui-menu-item[label="New folder…"]').filter({ visible: true }).click()
  await tree.getByLabel('Folder name').fill(folder)
  await tree.getByRole('button', { name: 'Add' }).click()
  const row = tree.locator(`uui-menu-item[label="${folder}"]`)
  await expect(row).toBeVisible()

  await row.locator('#menu-item').first().hover()
  await tree.getByRole('button', { name: `Actions for ${folder}` }).click()
  await tree.locator('uui-menu-item[label="Delete"]').click()
  await expect(row).toHaveCount(0)

  await tree.getByRole('link', { name: 'Forms', exact: true }).click()
  await expect(page).toHaveURL(/\/structure\/forms$/)
})

test('Workflows is a node in Structure, below Forms, started from its tree', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
  )
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  await expect(
    page.locator('umb-section-sidebar uui-menu-item[label="Workflows"]').first(),
  ).toBeVisible({ timeout: 30_000 })
  const names = await page
    .locator('umb-section-sidebar uui-menu-item[label]')
    .evaluateAll((items) => items.map((item) => item.getAttribute('label')))
  const at = (label: string) => names.indexOf(label)
  expect(at('Workflows')).toBeGreaterThan(at('Forms'))
  expect(at('Languages')).toBe(-1)
  const tree = page
    .locator('crombolo-definition-tree')
    .filter({ has: page.locator('uui-menu-item[label="Workflows"]') })
  await expect(tree.locator('uui-menu-item[label="Approvals"]')).toHaveCount(0)

  await tree.getByRole('link', { name: 'Workflows', exact: true }).click()
  await expect(page).toHaveURL(/\/section\/content\/structure\/workflows$/)
  await expect(page.locator('crombolo-workflow-designer')).toBeVisible()
  await expect(strip(page).getByRole('link', { name: 'Components' })).toHaveAttribute(
    'aria-current',
    'page',
  )

  // A workflow is started from the tree, as a form or a content type is, not from the list.
  await expect(page.locator('crombolo-workflow-designer .create')).toHaveCount(0)
  await tree.locator('uui-menu-item[label="Workflows"] #menu-item').first().hover()
  // "+" beside "…", as every tree has it for a new item.
  await tree.getByRole('button', { name: 'New workflow' }).click()
  await expect(page).toHaveURL(/structure\/workflows\?new=/)
  await expect(page.getByRole('button', { name: 'Back to the list' })).toBeVisible()
  await expect(tree).toBeVisible()
})

test('a form is opened from the tree, its Entries tab opening them in Approvals', async ({
  page,
}) => {
  const alias = `tree${Math.random().toString(36).slice(2, 7)}`
  await page.route('**/crombolo/api/forms', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const body = await response.json()
    body.items.push({ key: alias, alias, name: 'From the tree', folder: '' })
    await route.fulfill({ response, json: body })
  })
  await page.route(`**/crombolo/api/forms/${alias}`, (route) =>
    route.fulfill({
      json: {
        definition: {
          key: alias,
          alias,
          name: 'From the tree',
          storeEntries: true,
          pages: [{ groups: [{ columns: 1, fields: [] }] }],
          workflows: [],
        },
      },
    }),
  )
  await signIn(page)
  // The retired Forms place's address opens Components' forms (story 542).
  await page.goto('/crombolo/section/content/forms')
  await expect(page).toHaveURL(/\/section\/content\/structure\/forms$/)
  await page
    .locator('crombolo-definition-tree')
    .getByRole('link', { name: 'From the tree' })
    .click()
  const form = page.locator('crombolo-forms-overview')
  await expect(form.getByRole('tab', { name: 'Design' })).toBeVisible()
  await expect(form.getByRole('tab', { name: 'Entries' })).toHaveAttribute(
    'href',
    new RegExp(`/section/inbox/view/items\\?kind=entry&show=everything&form=${alias}$`),
  )
})

test('a site that cannot change them says so, and offers no way to', async ({ page }) => {
  await page.route('**/crombolo/api/forms', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), readOnlyBecause: 'site' } })
  })
  await signIn(page)
  await page.goto('/crombolo/section/content/forms')
  const list = page.locator('crombolo-forms-overview')
  await expect(list.getByRole('status')).toContainText("can't be changed here")
  await expect(list.getByRole('button', { name: 'Create' })).toHaveCount(0)
  const tree = page.locator('crombolo-definition-tree')
  await expect(tree.getByRole('status')).toContainText("can't be changed here")
  await expect(tree.getByRole('button', { name: 'Actions for Forms' })).toHaveCount(0)
})

test('where its types cannot be changed here, the tree lists them and offers nothing', async ({
  page,
}) => {
  await page.route('**/crombolo/api/types', async (route) => {
    const listed = await (await route.fetch()).json()
    await route.fulfill({ json: { ...listed, editable: false, creatable: false } })
  })
  await signIn(page)
  await page.goto('/crombolo/section/content/structure/content-types')
  const types = page.locator('crombolo-type-tree')
  await expect(types.locator('uui-menu-item[label="Home Page"]')).toBeVisible()
  await expect(types.getByRole('button', { name: /^Actions for/ })).toHaveCount(0)
  await expect(page.locator('umb-section-sidebar .read-only')).toHaveCount(0)
})

test('a page leads to its content type', async ({ page }) => {
  const API = '/crombolo/management/api/v1'
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const homeType = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const detail = (await (await page.request.get(`${API}/document-type/${homeType.id}`)).json()) as {
    defaultTemplate: { id: string } | null
  }
  const name = `Linked ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: homeType.id },
      template: detail.defaultTemplate,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  await goToSection(page, 'Content')
  await settle(page)
  const tree = page.locator('umb-section-sidebar')
  await expect(async () => {
    await tree.getByRole('link', { name, exact: true }).hover()
    await page
      .getByRole('button', { name: `View actions for '${name}'` })
      .first()
      .click({ force: true, timeout: 2_000 })
    await page
      .getByTestId('entity-action:Crombolo.EntityAction.Document.EditContentType')
      .filter({ visible: true })
      .first()
      .click({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/section\/content\/structure\/workspace\/document-type\/edit\//)
})

test('the tree beside each place keeps the one width the reader chose', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/content')
  await page.evaluate(() => localStorage.setItem('umb-split-panel-position', '360px'))
  for (const [address, tree] of [
    ['/crombolo/section/content', 'umb-section-sidebar'],
    ['/crombolo/section/content/structure', 'umb-section-sidebar:not([hidden])'],
    ['/crombolo/section/content/forms', 'umb-section-sidebar'],
  ] as const) {
    await page.goto(address)
    const sidebar = page.locator(tree).first()
    await expect(sidebar).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(async () => Math.round((await sidebar.boundingBox())?.width ?? 0), {
        message: address,
      })
      .toBe(360)
  }
})

test('member types are a row of Members, and their old addresses open there (633)', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/member-types')
  await expect(page).toHaveURL(/\/section\/member-management/, { timeout: 30_000 })
  const row = page.locator('crombolo-definition-type-tree uui-menu-item[label="Member types"]')
  await row.getByText('Member types', { exact: true }).click()
  await row.getByText('Built in', { exact: true }).click()
  await row.locator('uui-menu-item[label="Member"]').getByText('Member', { exact: true }).click()
  const editor = /\/section\/member-management\/workspace\/member-type\/edit\/([0-9a-f-]+)/
  await expect(page).toHaveURL(editor)
  await expect(page.locator('umb-member-type-workspace-editor')).toBeVisible()
  await expect(row).toBeVisible()
  const key = editor.exec(page.url())?.[1]
  for (const old of ['settings', 'content/structure']) {
    await page.goto(`/crombolo/section/${old}/workspace/member-type/edit/${key}`)
    await expect(page, old).toHaveURL(editor, { timeout: 30_000 })
    await expect(page.locator('umb-member-type-workspace-editor')).toBeVisible()
  }
  await page.goto('/crombolo/section/settings')
  await expect(page.locator('crombolo-settings-landing')).toContainText('Users and groups')
  await expect(page.locator('crombolo-settings-landing')).not.toContainText('Member types')
})
