/**
 * Story 592: a page's History tab. It opens at the language the workspace has open, lists
 * what each version changed there, compares one with the draft, and restores that
 * language as a draft, asking first when it would replace unpublished changes. Story 714: from
 * the bar at the foot, a merge is one entry with its comments, and the list is five a page.
 */
import { expect, inMain, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('a page’s history in one language, compared and restored in a workspace', async ({ page }) => {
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
  const key = await inMain(page, async (headers) => {
    const made = await page.request.post(`${API}/document`, {
      headers,
      data: { ...body('Welcome home', 'Velkommen'), documentType: { id: typeId }, parent: null },
    })
    expect(made.status(), await made.text()).toBe(201)
    return made.headers()['umb-generated-resource'] as string
  })
  const { headers } = await workInWorkspace(page)
  const save = async (en: string, da: string) => {
    const read = await page.request.get(`${API}/document/${key}`, { headers })
    const saved = await page.request.put(`${API}/document/${key}`, {
      headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
      data: body(en, da),
    })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }
  await save('Welcome home', 'Hej')
  await save('Welcome back', 'Hej')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/en-US/view/history`)
  const tab = page.locator('crombolo-history-tab')
  const versions = tab.getByRole('region', { name: 'Versions' }).getByRole('button')
  // English: the current one and Main's, not the save that changed Danish alone.
  await expect(versions).toHaveCount(2, { timeout: 30_000 })
  await expect(versions.first()).toContainText('Current')

  const compare = tab.getByRole('region', { name: 'Compare' })
  // The first has nothing before it; compared with the current one, it is the earlier side.
  await compare
    .locator('uui-select[label="Compared with"] select')
    .selectOption({ label: 'Current' })
  await expect(compare.locator('.del')).toHaveText('home')
  await expect(compare.locator('.add')).toHaveText('back')

  const bar = page.locator('umb-workspace-footer')
  await expect(bar.getByRole('button', { name: /^Save/ })).toHaveCount(0)
  await bar.getByRole('button', { name: /^Restore English/ }).click()
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText('Restoring replaces these changes')
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(versions).toHaveCount(3)

  const now = (await (await page.request.get(`${API}/document/${key}`, { headers })).json()) as {
    values: Array<{ culture: string | null; value: unknown }>
  }
  expect(now.values.find((v) => v.culture === 'en-US')?.value).toBe('Welcome home')
  expect(now.values.find((v) => v.culture === 'da-DK')?.value).toBe('Hej')

  // The tab takes the place of Umbraco's box on the Info view.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/en-US/view/info`)
  await expect(page.locator('umb-document-workspace-view-info')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('umb-document-history-workspace-info-app')).toHaveCount(0)
  await expect(page.locator('crombolo-page-changes')).toHaveCount(0)
  // `Save…` where it asks which languages.
  await expect(bar.getByRole('button', { name: /^Save(…|\.\.\.)?$/ })).toBeVisible()
  await expect(bar.getByRole('button', { name: /^Restore/ })).toHaveCount(0)
})

test('a merge is one entry, compared with the version before it, its comments below', async ({
  page,
}) => {
  const WORKSPACES = '/crombolo/crombolo/api/workspaces'
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const suffix = Math.random().toString(36).slice(2, 7)
  const name = `Opening hours ${suffix}`
  const body = (title: string) => ({
    template: null,
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name }],
  })
  const made = await inMain(page, (headers) =>
    page.request.post(`${API}/document`, {
      headers,
      data: {
        ...body('Nine to five'),
        documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
        parent: null,
      },
    }),
  )
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const save = async (title: string, headers: Record<string, string> = {}) => {
    const saved = await page.request.put(`${API}/document/${key}`, {
      headers: { ...headers, 'if-match': '*' },
      data: body(title),
    })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }
  const opened = await page.request.post(WORKSPACES, { data: { name: `Summer ${suffix}` } })
  expect(opened.status(), await opened.text()).toBe(201)
  const workspace = ((await opened.json()) as { key: string }).key
  await save('Seven to nine', { 'crombolo-workspace': workspace })
  const said = await page.request.post('/crombolo/crombolo/api/comments', {
    headers: { 'crombolo-workspace': workspace },
    data: { page: key, text: 'Sundays too?' },
  })
  expect(said.status(), await said.text()).toBe(200)
  const plan = (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
    findings?: Array<{ id: string }>
  }
  const merged = await page.request.post(`${WORKSPACES}/${workspace}/publish`, {
    data: { accept: (plan.findings ?? []).map((f) => f.id) },
  })
  expect(merged.status(), await merged.text()).toBe(200)
  for (const hour of ['one', 'two', 'three', 'four'])
    await inMain(page, (headers) => save(`Until ${hour}`, headers))

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/invariant/view/history`)
  const tab = page.locator('crombolo-history-tab')
  const list = tab.getByRole('region', { name: 'Versions' })
  const compare = tab.getByRole('region', { name: 'Compare' })
  const bar = page.locator('umb-workspace-footer')
  await expect(list.getByRole('listitem')).toHaveCount(5, { timeout: 30_000 })

  // The newest has nothing said on it; the fifth has.
  await expect(compare.getByRole('heading', { name: 'Comments' })).toBeVisible()
  await expect(compare).not.toContainText('Sundays too?')
  await list.getByRole('button', { name: `Summer ${suffix}` }).click()
  await expect(compare.getByRole('heading', { name: `Summer ${suffix}` })).toBeVisible()
  await expect(compare).toContainText(/Published .+ by /)
  await expect(compare.locator('table')).toContainText('Nine to five')
  await expect(compare.locator('table')).toContainText('Seven to nine')
  await expect(compare).toContainText('Sundays too?')

  const ticked = bar.getByRole('button', { name: 'Restore selected properties as draft' })
  await expect(ticked).toBeDisabled()
  await compare.locator('uui-checkbox', { hasText: 'Title' }).click()
  await expect(ticked).toBeEnabled()

  // The page as it was made is on the second page.
  await list.getByRole('button', { name: 'Next page' }).click()
  await expect(list.getByRole('listitem')).toHaveCount(1)
})

test('a restore across a changed type says first what it keeps', async ({ page }) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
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
  const made = await page.request.post(`${API}/document-type`, { headers, data: type })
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
    headers,
    data: { ...content({ words: 'Before' }), documentType: { id: typeId }, parent: null },
  })
  expect(created.status(), await created.text()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const changed = await page.request.put(`${API}/document-type/${typeId}`, {
    headers,
    data: { ...type, properties: [title, property('summary', 'Summary')] },
  })
  expect(changed.status(), await changed.text()).toBe(200)
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': '*' },
    data: content({ words: 'After', summary: 'Added later' }),
  })
  expect(saved.status(), await saved.text()).toBe(200)

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/invariant/view/history`)
  const bar = page.locator('umb-workspace-footer')
  await bar.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 30_000 })
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText('Kept, as it was added later: Summary')
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => {
      const now = (await (
        await page.request.get(`${API}/document/${key}`, { headers })
      ).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
      return Object.fromEntries(now.values.map((v) => [v.alias, v.value]))
    })
    .toEqual({ words: 'Before', summary: 'Added later' })
})
