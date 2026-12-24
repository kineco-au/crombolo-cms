/**
 * Story 785: a site's own back-office code publishes through `@crombolo/crombolo/publishing`, as
 * the back office's own buttons do: its panel calls each of the five, on this site, where Main
 * is changed directly, and on one whose Main takes changes only from a workspace. A page open in the
 * editor beside it is saved first, with what is typed, a new one not yet saved included.
 */
import type { Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  expect,
  expectSavedIn,
  MERGE_ONLY_SCREEN_PAGE,
  MERGE_ONLY_URL,
  settle,
  signIn,
  test,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function signInTo(page: Page, site: string) {
  await expect
    .poll(
      () =>
        page.request.get(`${site}/crombolo`).then(
          (answer) => answer.ok(),
          () => false,
        ),
      { timeout: 60_000 },
    )
    .toBe(true)
  await page.goto(`${site}/crombolo`)
  await page.locator('input[name="username"]').fill(BROWSER_ADMIN.login)
  await page.locator('input[name="password"]').fill(BROWSER_ADMIN.password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })
  await settle(page)
}

async function homeType(page: Page, site: string): Promise<string> {
  const types = (await (
    await page.request.get(`${site}${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return (types.items.find((t) => t.name === 'Home Page') as { id: string }).id
}

/** A published page in Main, made through the Management API. */
async function madePage(page: Page, name: string): Promise<string> {
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: await homeType(page, '') },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.ok(), await published.text()).toBe(true)
  return key
}

async function keyOf(page: Page, site: string, name: string) {
  const root = (await (
    await page.request.get(`${site}${API}/tree/document/root?skip=0&take=50`)
  ).json()) as { items: Array<{ id: string; variants: Array<{ name: string }> }> }
  return root.items.find((i) => i.variants[0]?.name === name)?.id as string
}

type Read = {
  values: Array<{ alias: string; value: unknown }>
  variants: Array<{ state: string; scheduledPublishDate: string | null }>
}
const read = async (page: Page, site: string, key: string) =>
  (await (await page.request.get(`${site}${API}/document/${key}`)).json()) as Read
const titleOf = (doc: Read) => doc.values.find((v) => v.alias === 'title')?.value
const stateOf = (doc: Read) => doc.variants[0]?.state

/** The site's panel, opened from its toggle. */
async function openPanel(page: Page) {
  const panel = page.locator('crombolo-side-panel-host #panel')
  if (!(await panel.getByRole('button', { name: 'Publish', exact: true }).isVisible()))
    await page.locator('crombolo-side-panel-toggle uui-button[label="Publishing"]').click()
  await expect(panel.getByRole('button', { name: 'Publish', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  const said = panel.locator('[data-mark="answer"]')
  return {
    fill: (label: string, value: string) => panel.getByLabel(label, { exact: true }).fill(value),
    /** Clicks one of its buttons, and answers what the call answered. */
    run: async (label: string) => {
      await panel.getByRole('button', { name: label, exact: true }).click()
      await expect(said).not.toBeEmpty({ timeout: 30_000 })
      const text = (await said.textContent()) ?? ''
      expect(text.startsWith('Threw'), text).toBe(false)
      return JSON.parse(text) as Record<string, unknown>
    },
  }
}

const later = () => {
  const at = new Date(Date.now() + 3 * 86_400_000)
  at.setMilliseconds(0)
  return at.toISOString()
}

test('where Main is changed directly, each call does its work in Main', async ({ page }) => {
  await signIn(page)
  const word = Math.random().toString(36).slice(2, 7)
  const key = await madePage(page, `Hours ${word}`)

  // Open in the editor beside it, what is typed is saved first, and the editor shows it saved.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  await title.fill(`Typed ${word}`)
  const panel = await openPanel(page)
  await panel.fill('Page key', key)
  expect(await panel.run('Publish')).toMatchObject({ outcome: 'done', route: 'main' })
  expect(titleOf(await read(page, '', key))).toBe(`Typed ${word}`)
  expect(stateOf(await read(page, '', key))).toBe('Published')

  await panel.fill('Title', `Draft ${word}`)
  expect(await panel.run('Save draft')).toMatchObject({ outcome: 'done', route: 'main' })
  expect(stateOf(await read(page, '', key))).toBe('PublishedPendingChanges')

  const at = later()
  await panel.fill('At', at)
  expect(await panel.run('Schedule')).toMatchObject({ outcome: 'done' })
  expect((await read(page, '', key)).variants[0]?.scheduledPublishDate).toBe(at)

  expect(await panel.run('Unpublish')).toMatchObject({ outcome: 'done', route: 'main' })
  expect(stateOf(await read(page, '', key))).toBe('Draft')

  // A workspace merged by its key.
  const opened = await page.request.post(WORKSPACES, { data: { name: `Screen ${word}` } })
  const { key: workspace } = (await opened.json()) as { key: string }
  const inside = { 'crombolo-workspace': workspace }
  const current = await page.request.get(`${API}/document/${key}`, { headers: inside })
  const doc = (await current.json()) as Read
  const put = await page.request.put(`${API}/document/${key}`, {
    headers: { ...inside, 'if-match': current.headers().etag ?? '*' },
    data: {
      ...doc,
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: `Merged ${word}` } : v)),
    },
  })
  expect(put.status(), await put.text()).toBe(200)
  await panel.fill('Workspace key', workspace)
  expect(await panel.run('Publish workspace')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(titleOf(await read(page, '', key))).toBe(`Merged ${word}`)
})

test('a change a site’s button leaves in a workspace says which, with a way to it (story 792)', async ({
  page,
}) => {
  await signIn(page)
  const word = Math.random().toString(36).slice(2, 7)
  const name = `Tides ${word}`
  const key = await madePage(page, name)
  const workflow = `/crombolo/crombolo/api/approvals/workflows/tides${word}`
  const covered = await page.request.put(workflow, {
    data: {
      workflow: {
        alias: `tides${word}`,
        name: 'Tides check',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
        onChange: 'keep',
        stages: [
          {
            alias: 'review',
            name: 'Review',
            approvers: ['admin'],
            required: 'one',
            next: [],
            sendBack: 'editor',
            position: { x: 0, y: 0 },
          },
        ],
      },
    },
  })
  expect(covered.status(), await covered.text()).toBe(200)
  try {
    await page.goto('/crombolo/section/content')
    await settle(page)
    const panel = await openPanel(page)
    await panel.fill('Page key', key)
    expect(await panel.run('Publish')).toMatchObject({ outcome: 'sent', workspace: { name } })
    const sent = await expectSavedIn(page, name, { open: true })
    const popup = page.waitForEvent('popup')
    await sent.getByRole('link', { name: 'Open' }).click()
    const there = await popup
    await expect(workspaceSwitch(there)).toContainText(name, { timeout: 30_000 })
    await expect(there).toHaveURL(new RegExp(`/workspace/document/edit/${key}`, 'i'))
    await there.close()
    await expect(workspaceSwitch(page)).toContainText('Main')

    const aside = `Aside ${word}`
    await panel.fill('Title', `Typed ${word}`)
    await panel.fill('Workspace key', aside)
    expect(await panel.run('Save aside')).toMatchObject({ outcome: 'done', route: 'workspace' })
    await expectSavedIn(page, aside, { open: true })
  } finally {
    await page.request.delete(workflow, { data: { accept: ['workflow-requests-withdrawn'] } })
  }
})

test('where Main takes changes only from a workspace, each call goes there by one', async ({
  page,
}) => {
  await signInTo(page, MERGE_ONLY_URL)
  const key = await keyOf(page, MERGE_ONLY_URL, MERGE_ONLY_SCREEN_PAGE)
  const openWorkspaces = async () =>
    (
      (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}?all=true`)).json()) as {
        items: Array<{ state: string; main?: boolean }>
      }
    ).items.filter((w) => !w.main && w.state === 'open').length

  await page.goto(`${MERGE_ONLY_URL}/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  await title.fill('Open at nine')
  const panel = await openPanel(page)
  await panel.fill('Page key', key)
  // Another file's test may have left one open.
  const left = await openWorkspaces()

  // A dry run says what it would do and writes nothing.
  expect(await panel.run('Try publish')).toMatchObject({
    outcome: 'done',
    route: 'to-main',
    dryRun: true,
  })
  expect(titleOf(await read(page, MERGE_ONLY_URL, key))).toBe(MERGE_ONLY_SCREEN_PAGE)
  expect(await openWorkspaces()).toBe(left)

  expect(await panel.run('Publish')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(titleOf(await read(page, MERGE_ONLY_URL, key))).toBe('Open at nine')
  expect(stateOf(await read(page, MERGE_ONLY_URL, key))).toBe('Published')

  await panel.fill('Title', 'Open at ten')
  expect(await panel.run('Save draft')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(stateOf(await read(page, MERGE_ONLY_URL, key))).toBe('PublishedPendingChanges')

  const at = later()
  await panel.fill('At', at)
  expect(await panel.run('Schedule')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect((await read(page, MERGE_ONLY_URL, key)).variants[0]?.scheduledPublishDate).toBe(at)

  expect(await panel.run('Unpublish')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(stateOf(await read(page, MERGE_ONLY_URL, key))).toBe('Draft')

  const opened = await page.request.post(`${MERGE_ONLY_URL}${WORKSPACES}`, {
    data: { name: 'Screen merge' },
  })
  const { key: workspace } = (await opened.json()) as { key: string }
  await panel.fill('Workspace key', workspace)
  expect(await panel.run('Publish workspace')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(await openWorkspaces()).toBe(left)
})

test('a new page, not yet saved, open in the editor, is made and published by the one request', async ({
  page,
}) => {
  await signInTo(page, MERGE_ONLY_URL)
  const word = Math.random().toString(36).slice(2, 7)
  const name = `Visit us ${word}`
  await page.goto(
    `${MERGE_ONLY_URL}/crombolo/section/content/workspace/document/create/parent/document-root/null/${await homeType(page, MERGE_ONLY_URL)}`,
  )
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  await page.getByRole('textbox', { name: 'Enter a name...' }).fill(name)
  await title.fill(`Typed ${word}`)
  // The key the editor gave the page it is making, from the back office's own half.
  const made = await page.evaluate(async () => {
    const base = (document.querySelector('base')?.getAttribute('href') ?? '/').replace(/\/$/, '')
    const loaded = new URL(`${base}/crombolo/publishing.js`, location.href).href
    const half = (await import(loaded)) as { openEditors: Set<{ getUnique(): string }> }
    return [...half.openEditors].map((editor) => editor.getUnique())[0] as string
  })
  expect(made).toMatch(/^[0-9a-f-]{36}$/)
  const sent: Array<Record<string, unknown>> = []
  page.on('request', (request) => {
    if (/\/crombolo\/api\/publishing\/publish$/.test(request.url()))
      sent.push(request.postDataJSON() as Record<string, unknown>)
  })
  const panel = await openPanel(page)
  await panel.fill('Page key', made)
  const answer = await panel.run('Publish')
  expect(answer).toMatchObject({ outcome: 'done', route: 'to-main', name })
  // Sent as made: no page key of its own, its values carrying it.
  expect(sent).toHaveLength(1)
  expect(sent[0]).not.toHaveProperty('page')
  expect((sent[0]?.values as { id?: string } | undefined)?.id).toBe(made)
  const key = (answer.pages as Array<{ key: string }>)[0]?.key as string
  expect(key.toLowerCase()).toBe(made.toLowerCase())
  const doc = await read(page, MERGE_ONLY_URL, key)
  expect(titleOf(doc)).toBe(`Typed ${word}`)
  expect(stateOf(doc)).toBe('Published')
  // The editor opens the page it made, as saved.
  await expect(page).toHaveURL(new RegExp(`/workspace/document/edit/${key}`, 'i'), {
    timeout: 30_000,
  })
  const workspaces = (
    (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}?all=true`)).json()) as {
      items: Array<{ name: string; state: string }>
    }
  ).items.filter((w) => w.name === name)
  expect(workspaces.map((w) => w.state)).toEqual(['published'])
})
