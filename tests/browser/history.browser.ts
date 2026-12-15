/**
 * Story 592: a page's History tab. It opens at the language the workspace has open, lists
 * what each version changed there, compares one with the draft, and restores that
 * language as a draft, asking first when it would replace unpublished changes.
 */
import { expect, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('a page’s history in one language, compared and restored as a draft', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/tree/document-type/root?take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const typeId = types.items.find((t) => t.name === 'Variant page')?.id as string
  const type = (await (await page.request.get(`${API}/document-type/${typeId}`)).json()) as {
    defaultTemplate: { id: string } | null
  }
  const suffix = Math.random().toString(36).slice(2, 7)
  const body = (en: string, da: string) => ({
    template: type.defaultTemplate,
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: en },
      { alias: 'title', culture: 'da-DK', segment: null, value: da },
    ],
    variants: [
      { culture: 'en-US', segment: null, name: `History ${suffix}` },
      { culture: 'da-DK', segment: null, name: `Historie ${suffix}` },
    ],
  })
  const made = await page.request.post(`${API}/document`, {
    data: { ...body('Welcome home', 'Velkommen'), documentType: { id: typeId }, parent: null },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const save = async (en: string, da: string) => {
    const read = await page.request.get(`${API}/document/${key}`)
    const saved = await page.request.put(`${API}/document/${key}`, {
      headers: { 'if-match': read.headers().etag ?? '*' },
      data: body(en, da),
    })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }
  await save('Welcome home', 'Hej')
  await save('Welcome back', 'Hej')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/en-US/view/history`)
  const tab = page.locator('crombolo-history-tab')
  const versions = tab.getByRole('region', { name: 'Versions' }).getByRole('button')
  // English: the draft and the page as made, not the save that changed Danish alone.
  await expect(versions).toHaveCount(2, { timeout: 30_000 })
  await expect(versions.first()).toContainText('Draft')

  const compare = tab.getByRole('region', { name: 'Compare' })
  await expect(compare.locator('.del')).toHaveText('home')
  await expect(compare.locator('.add')).toHaveText('back')

  await compare.getByRole('button', { name: /^Restore English.* as draft$/ }).click()
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText("aren't published")
  await dialog.getByRole('button', { name: 'Replace draft and restore' }).click()
  await expect(versions).toHaveCount(3)

  const now = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    values: Array<{ culture: string | null; value: unknown }>
    variants: Array<{ state: string }>
  }
  expect(now.values.find((v) => v.culture === 'en-US')?.value).toBe('Welcome home')
  expect(now.values.find((v) => v.culture === 'da-DK')?.value).toBe('Hej')
  expect(now.variants.every((v) => v.state === 'Draft')).toBe(true)

  // The tab takes the place of Umbraco's box on the Info view.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/en-US/view/info`)
  await expect(page.locator('umb-document-workspace-view-info')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('umb-document-history-workspace-info-app')).toHaveCount(0)
})

test('a restore across a changed type says first what it keeps', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const from = types.items.find((t) => t.name === 'Home Page')?.id
  const body = await (await page.request.get(`${API}/document-type/${from}`)).json()
  const suffix = Math.random().toString(36).slice(2, 7)
  const typeId = crypto.randomUUID()
  const property = (alias: string, name: string) => ({
    ...body.properties[0],
    id: crypto.randomUUID(),
    container: null,
    alias,
    name,
  })
  const title = property('words', 'Words')
  const type = {
    ...body,
    id: typeId,
    alias: `restored${suffix}`,
    name: `Restored ${suffix}`,
    compositions: [],
    allowedDocumentTypes: [],
    allowedTemplates: [],
    defaultTemplate: null,
    containers: [],
    properties: [title],
  }
  const made = await page.request.post(`${API}/document-type`, { data: type })
  expect(made.status(), await made.text()).toBe(201)
  const content = (values: Record<string, string>) => ({
    template: null,
    values: Object.entries(values).map(([alias, value]) => ({
      alias,
      culture: null,
      segment: null,
      value,
    })),
    variants: [{ culture: null, segment: null, name: `Restored ${suffix}` }],
  })
  const created = await page.request.post(`${API}/document`, {
    data: { ...content({ words: 'Before' }), documentType: { id: typeId }, parent: null },
  })
  expect(created.status(), await created.text()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const changed = await page.request.put(`${API}/document-type/${typeId}`, {
    data: { ...type, properties: [title, property('summary', 'Summary')] },
  })
  expect(changed.status(), await changed.text()).toBe(200)
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { 'if-match': '*' },
    data: content({ words: 'After', summary: 'Added later' }),
  })
  expect(saved.status(), await saved.text()).toBe(200)

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/invariant/view/history`)
  const compare = page.locator('crombolo-history-tab').getByRole('region', { name: 'Compare' })
  await compare.getByRole('button', { name: 'Restore as draft' }).click({ timeout: 30_000 })
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText('Kept, as it was added later: Summary')
  await dialog.getByRole('button', { name: 'Replace draft and restore' }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => {
      const now = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
      return Object.fromEntries(now.values.map((v) => [v.alias, v.value]))
    })
    .toEqual({ words: 'Before', summary: 'Added later' })
})
