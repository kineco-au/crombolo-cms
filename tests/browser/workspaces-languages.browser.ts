/**
 * Story 470: workspaces on a site in two languages. The suite's site has Danish beside
 * English from boot. A page renamed in one language merges with nothing to settle; renamed
 * in the same language in Main too, that language alone conflicts; a translation
 * added in a workspace is published by its merge; a rollback brings back each
 * language's name; and the back office finds a page by its Danish name.
 */
import type { Page } from '@playwright/test'
import {
  confirmPublish,
  expect,
  goToSection,
  saveInWorkspace,
  settle,
  signIn,
  test,
  workspaceControl,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const run = () => Math.random().toString(36).slice(2, 7)

interface Detail {
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; name: string; state: string }>
  template: { id: string } | null
}

/** A page of the two-language type, made and published in Main through the API. */
async function sharedPage(page: Page, names: Record<string, string>): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/tree/document-type/root?take=100`)
  ).json()) as {
    items: Array<{ id: string; name: string }>
  }
  const typeId = types.items.find((t) => t.name === 'Variant page')?.id as string
  const type = (await (await page.request.get(`${API}/document-type/${typeId}`)).json()) as {
    defaultTemplate: { id: string } | null
  }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: typeId },
      template: type.defaultTemplate,
      parent: null,
      values: [{ alias: 'title', culture: 'en-US', segment: null, value: 'Welcome' }],
      variants: Object.entries(names).map(([culture, name]) => ({ culture, segment: null, name })),
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: Object.keys(names).map((culture) => ({ culture })) },
  })
  expect(published.status(), await published.text()).toBeLessThan(300)
  return key
}

const detail = async (page: Page, key: string) =>
  (await (await page.request.get(`${API}/document/${key}`)).json()) as Detail

/** Each language's name in Main. */
const sharedNames = async (page: Page, key: string) =>
  Object.fromEntries((await detail(page, key)).variants.map((v) => [v.culture, v.name]))

/** Renamed in Main through the API, as someone else working there would. */
async function renameInShared(page: Page, key: string, names: Record<string, string>) {
  const read = await page.request.get(`${API}/document/${key}`)
  const now = (await read.json()) as Detail
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { 'if-match': read.headers().etag ?? '*' },
    data: {
      template: now.template,
      values: now.values,
      variants: now.variants.map((v) => ({
        culture: v.culture,
        segment: null,
        name: names[v.culture ?? ''] ?? v.name,
      })),
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)
}

/** A new workspace from the buttons beside the switch, which the tab is then in. */
async function openWorkspace(page: Page, name: string) {
  await goToSection(page, 'Content')
  await settle(page)
  await workspaceControl(page, 'New workspace').click()
  const dialog = page.locator('dialog.crombolo-workspace-dialog')
  await dialog.locator('input[name="name"]').fill(name)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(workspaceSwitch(page)).toContainText(name)
}

/** Renamed in the editor, in the language it opens in (English), and saved in that language. */
async function renameInEditor(page: Page, key: string, name: string) {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await page.locator('#name-input input').fill(name)
  await saveInWorkspace(page).click()
  // A page in two languages asks which to save; English is the one being edited.
  const choose = page.locator('uui-dialog-layout').filter({ hasText: 'Select all' }).first()
  await choose.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('uui-toast-notification').filter({ hasText: /saved/i })).toBeVisible()
}

/** The merge view, from the button in the bar. */
async function mergeView(page: Page) {
  await settle(page)
  await workspaceControl(page, 'Merge into Main').click()
  await expect(page).toHaveURL(/view=merge/)
  return page.locator('crombolo-workspaces-page')
}

async function mergeIt(page: Page) {
  const place = page.locator('crombolo-workspaces-page')
  await place.getByRole('button', { name: 'Merge into Main', exact: true }).click()
  await confirmPublish(page)
  await expect(page).toHaveURL(/view=merged&change=[0-9a-f-]+/, { timeout: 15_000 })
}

test('a page renamed in one language merges with nothing to settle', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const id = run()
  await signIn(page)
  const key = await sharedPage(page, { 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })
  await openWorkspace(page, `Summer ${id}`)
  await renameInEditor(page, key, `Summer home ${id}`)
  expect(await sharedNames(page, key)).toEqual({ 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })

  const place = await mergeView(page)
  await expect(place.locator('.chip.warn')).toHaveCount(0)
  await expect(place.locator('.conflict-card')).toHaveCount(0)
  await mergeIt(page)
  await expect
    .poll(() => sharedNames(page, key))
    .toEqual({ 'en-US': `Summer home ${id}`, 'da-DK': `Hjem ${id}` })
})

test('renamed in the same language in Main too, that language alone conflicts', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const id = run()
  await signIn(page)
  const key = await sharedPage(page, { 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })
  await openWorkspace(page, `Summer ${id}`)
  await renameInEditor(page, key, `Summer home ${id}`)
  await renameInShared(page, key, { 'en-US': `Start ${id}` })

  const place = await mergeView(page)
  const cards = place.locator('.conflict-card')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('its name in en-US')
  await expect(cards.first()).toContainText(`Summer home ${id}`)
  await expect(cards.first()).toContainText(`Start ${id}`)
  await cards.first().getByRole('button', { name: "Keep the workspace's" }).click()
  await expect(cards).toHaveCount(0)
  // Main's rename was only saved, so publishing over it is asked about (story 782).
  await place.getByRole('checkbox').check()
  await mergeIt(page)
  await expect
    .poll(() => sharedNames(page, key))
    .toEqual({ 'en-US': `Summer home ${id}`, 'da-DK': `Hjem ${id}` })
})

test('a translation added in a workspace is published by its merge', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const id = run()
  await signIn(page)
  const key = await sharedPage(page, { 'en-US': `Home ${id}` })
  await openWorkspace(page, `Translation ${id}`)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await page.getByRole('button', { name: 'Open version selector' }).click()
  await page
    .getByRole('button', { name: /Danish/ })
    .first()
    .click()
  await expect(page.getByRole('button', { name: 'Open version selector' })).toHaveAttribute(
    'title',
    'Danish',
  )
  await page.locator('#name-input input').fill(`Hjem ${id}`)
  await saveInWorkspace(page).click()
  const choose = page.locator('uui-dialog-layout').filter({ hasText: 'Select all' }).first()
  await choose.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('uui-toast-notification').filter({ hasText: /saved/i })).toBeVisible()
  // Not in Main until it merges.
  const states = async () =>
    Object.fromEntries((await detail(page, key)).variants.map((v) => [v.culture, v.state]))
  expect((await states())['da-DK']).not.toBe('Published')

  await mergeView(page)
  await mergeIt(page)
  await expect.poll(states).toEqual({ 'en-US': 'Published', 'da-DK': 'Published' })
  expect(await sharedNames(page, key)).toEqual({ 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })
})

test('rolled back to the version it was published as, it has both names again', async ({
  page,
}) => {
  const id = run()
  await signIn(page)
  const key = await sharedPage(page, { 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })
  await renameInShared(page, key, { 'en-US': `Start ${id}`, 'da-DK': `Begynd ${id}` })
  const versions = (await (
    await page.request.get(`${API}/document-version?documentId=${key}&skip=0&take=20`)
  ).json()) as { items: Array<{ id: string; isCurrentPublishedVersion: boolean }> }
  const published = versions.items.find((v) => v.isCurrentPublishedVersion)
  expect(published).toBeDefined()
  // No language named: every one of them (story 592).
  const rolled = await page.request.post(`${API}/document-version/${published?.id}/rollback`)
  expect(rolled.status(), await rolled.text()).toBeLessThan(300)
  expect(await sharedNames(page, key)).toEqual({ 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })

  // And the editor shows it so, in each language.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await expect(page.locator('#name-input input')).toHaveValue(`Home ${id}`)
  await page.getByRole('button', { name: 'Open version selector' }).click()
  await page
    .getByRole('button', { name: /Danish/ })
    .first()
    .click()
  await expect(page.locator('#name-input input')).toHaveValue(`Hjem ${id}`)
})

test('the back office finds a page by its Danish name, with no save after its publish', async ({
  page,
}) => {
  const id = run()
  await signIn(page)
  const key = await sharedPage(page, { 'en-US': `Home ${id}`, 'da-DK': `Hjem ${id}` })
  const found = async () =>
    (
      (await (
        await page.request.get(
          `${API}/item/document/search?query=${encodeURIComponent(`Hjem ${id}`)}&skip=0&take=10`,
        )
      ).json()) as { items: Array<{ id: string }> }
    ).items.map((item) => item.id)
  await expect.poll(found, { timeout: 15_000 }).toContain(key)
})
