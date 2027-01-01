/**
 * Story 785: a site's own back-office code publishes through `@crombolo/crombolo/publishing`, as
 * the back office's own buttons do: its panel saves a page into a workspace and publishes that, and
 * is refused where it names none (story 1119). A page open in the editor beside it is saved with
 * what is typed, a new one not yet saved included.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  expectSavedIn,
  inMain,
  settle,
  signIn,
  test,
  workInWorkspace,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'

async function homeType(page: Page): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return (types.items.find((t) => t.name === 'Home Page') as { id: string }).id
}

/** A page live in Main. */
const madePage = (page: Page, name: string): Promise<string> =>
  inMain(page, async (headers) => {
    const made = await page.request.post(`${API}/document`, {
      headers,
      data: {
        documentType: { id: await homeType(page) },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(made.status(), await made.text()).toBe(201)
    return made.headers()['umb-generated-resource'] as string
  })

type Read = {
  values: Array<{ alias: string; value: unknown }>
  variants: Array<{ state: string }>
}
const read = async (page: Page, key: string, headers: Record<string, string> = {}) =>
  (await (await page.request.get(`${API}/document/${key}`, { headers })).json()) as Read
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

test('a page is saved into a workspace, which is then published; Main itself takes none', async ({
  page,
  diagnostics,
}) => {
  // *Schedule* is answered 409, which the browser logs.
  diagnostics.allowed.push('publishing/schedule')
  await signIn(page)
  const word = Math.random().toString(36).slice(2, 7)
  const key = await madePage(page, `Hours ${word}`)
  await page.goto('/crombolo/section/content')
  await settle(page)
  const panel = await openPanel(page)
  await panel.fill('Page key', key)
  for (const label of ['Publish', 'Try publish', 'Unpublish'])
    expect(await panel.run(label)).toMatchObject({ outcome: 'refused', keptIn: null })
  // A page has no time of its own (story 1122).
  await panel.fill('At', later())
  expect(await panel.run('Schedule')).toMatchObject({ outcome: 'refused' })
  await panel.fill('Title', `Aside ${word}`)
  expect(await panel.run('Save draft')).toMatchObject({ outcome: 'refused', keptIn: null })
  expect(titleOf(await read(page, key))).toBe(`Hours ${word}`)
  expect(stateOf(await read(page, key))).toBe('Published')

  await panel.fill('Workspace key', `Opening ${word}`)
  const saved = await panel.run('Save aside')
  expect(saved).toMatchObject({ outcome: 'done', route: 'workspace' })
  expect(titleOf(await read(page, key))).toBe(`Hours ${word}`)
  await panel.fill('Workspace key', (saved.workspace as { key: string }).key)
  expect(await panel.run('Publish workspace')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(titleOf(await read(page, key))).toBe(`Aside ${word}`)
  expect(stateOf(await read(page, key))).toBe('Published')
})

test('in the tab’s workspace, what is typed in the editor is saved there, and goes live with it', async ({
  page,
}) => {
  await signIn(page)
  const word = Math.random().toString(36).slice(2, 7)
  const key = await madePage(page, `Hours ${word}`)
  const work = await workInWorkspace(page)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  await title.fill(`Typed ${word}`)
  const panel = await openPanel(page)
  await panel.fill('Page key', key)
  expect(await panel.run('Save draft')).toMatchObject({ outcome: 'done', route: 'workspace' })
  expect(titleOf(await read(page, key, work.headers))).toBe(`Typed ${word}`)
  expect(titleOf(await read(page, key))).toBe(`Hours ${word}`)
  // Its pages go live with it, never one by itself.
  expect(await panel.run('Publish')).toMatchObject({ outcome: 'refused' })

  expect(await panel.run('Unpublish')).toMatchObject({ outcome: 'done', route: 'workspace' })
  expect(stateOf(await read(page, key))).toBe('Published')
  await panel.fill('Workspace key', work.key)
  expect(await panel.run('Publish workspace')).toMatchObject({ outcome: 'done', route: 'to-main' })
  expect(stateOf(await read(page, key))).not.toBe('Published')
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
    await panel.fill('Title', `${name} at noon`)
    await panel.fill('Workspace key', name)
    const held = await panel.run('Save aside')
    expect(held).toMatchObject({ outcome: 'done', route: 'workspace', workspace: { name } })
    const sent = await expectSavedIn(page, name, { open: true })
    const popup = page.waitForEvent('popup')
    await sent.getByRole('link', { name: 'Open' }).click()
    const there = await popup
    await expect(workspaceSwitch(there)).toContainText(name, { timeout: 30_000 })
    await expect(there).toHaveURL(new RegExp(`/workspace/document/edit/${key}`, 'i'))
    await there.close()
    await expect(workspaceSwitch(page)).toContainText('Main')

    await panel.fill('Workspace key', (held.workspace as { key: string }).key)
    expect(await panel.run('Publish workspace')).toMatchObject({
      outcome: 'sent',
      workspace: { name },
    })
    expect(stateOf(await read(page, key))).toBe('Published')
  } finally {
    await page.request.delete(workflow, { data: { accept: ['workflow-requests-withdrawn'] } })
  }
})

test('a new page, not yet saved, open in the editor, is made by the one request', async ({
  page,
}) => {
  await signIn(page)
  const work = await workInWorkspace(page)
  const word = Math.random().toString(36).slice(2, 7)
  const name = `Visit us ${word}`
  await page.goto(
    `/crombolo/section/content/workspace/document/create/parent/document-root/null/${await homeType(page)}`,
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
    if (/\/crombolo\/api\/publishing\/save-draft$/.test(request.url()))
      sent.push(request.postDataJSON() as Record<string, unknown>)
  })
  const panel = await openPanel(page)
  await panel.fill('Page key', made)
  const answer = await panel.run('Save draft')
  expect(answer).toMatchObject({ outcome: 'done', route: 'workspace', name })
  // Sent as made: no page key of its own, its values carrying it.
  expect(sent).toHaveLength(1)
  expect(sent[0]).not.toHaveProperty('page')
  expect((sent[0]?.values as { id?: string } | undefined)?.id).toBe(made)
  const key = (answer.pages as Array<{ key: string }>)[0]?.key as string
  expect(key.toLowerCase()).toBe(made.toLowerCase())
  const doc = await read(page, key, work.headers)
  expect(titleOf(doc)).toBe(`Typed ${word}`)
  expect((await page.request.get(`${API}/document/${key}`)).status()).toBe(404)
  // The editor opens the page it made, as saved.
  await expect(page).toHaveURL(new RegExp(`/workspace/document/edit/${key}`, 'i'), {
    timeout: 30_000,
  })
})
