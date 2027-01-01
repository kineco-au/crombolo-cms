/**
 * Story 1149: *Changes* lists what waits, is scheduled and was published. A change with no
 * workspace is published, scheduled or made a workspace from its page, and one from another site
 * is applied there once its conflicts are settled.
 */
import type { Page } from '@playwright/test'
import {
  CHANGE_SWITCH,
  expect,
  MEMBERS_SOURCE_URL,
  publishNow,
  scheduling,
  settle,
  signIn,
  test,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'

/** A page published in Main through a workspace, with this title. */
async function publishedPage(page: Page, name: string): Promise<string> {
  const { key: workspace } = (await (
    await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name: `Make ${name}` } })
  ).json()) as { key: string }
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': workspace },
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  await publishWorkspace(page, workspace)
  return made.headers()['umb-generated-resource'] as string
}

async function publishWorkspace(page: Page, workspace: string, more: string[] = []) {
  const at = `/crombolo/crombolo/api/workspaces/${workspace}/publish`
  const { findings } = (await (await page.request.get(at)).json()) as {
    findings: Array<{ id: string }>
  }
  const done = await page.request.post(at, {
    data: { accept: [...findings.map((f) => f.id), ...more] },
  })
  expect(done.status(), await done.text()).toBe(200)
}

const titleOf = async (page: Page, key: string) => {
  const { values } = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  return values.find((v) => v.alias === 'title')?.value
}

/** A page's title changed in one step. */
async function change(page: Page, asked: Record<string, string>) {
  const made = await page.request.post(`${MEMBERS_SOURCE_URL}${CHANGE_SWITCH}`, { data: asked })
  expect(made.ok(), await made.text()).toBe(true)
}

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const rowOf = (page: Page, name: string) =>
  page
    .locator('crombolo-changes-list')
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) })

async function openList(page: Page) {
  await page.locator('crombolo-content-strip').getByRole('link', { name: 'Changes' }).click()
  await expect(page.locator('crombolo-changes-list h1')).toHaveText('Changes')
}

async function openChange(page: Page, name: string) {
  await rowOf(page, name).getByRole('link', { name }).click()
  await expect(page.locator('crombolo-change-page h1')).toHaveText(name, { timeout: 20_000 })
}

test('a waiting change is published, another scheduled and a third made a workspace', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const [now, later, work] = [`Now ${word}`, `Later ${word}`, `Work ${word}`]
  await signIn(page)
  const pages: string[] = []
  for (const name of [now, later, work]) {
    const key = await publishedPage(page, `Page ${name}`)
    pages.push(key)
    await change(page, { name, page: key, title: `${name} title` })
  }

  await page.goto('/crombolo/section/content')
  await settle(page)
  await openList(page)
  await expect(
    page.locator('umb-backoffice-header-sections').getByRole('tab', { name: 'Changes' }),
  ).toHaveCount(0)
  for (const name of [now, later, work])
    await expect(section(page, 'Waiting').getByText(name, { exact: true })).toBeVisible()
  await expect(rowOf(page, now)).toContainText('1 page edited · You')

  await openChange(page, now)
  await expect(section(page, 'What it changes')).toContainText(`Page ${now}`)
  await publishNow(page)
  await expect(section(page, 'What it changed')).toContainText(`Page ${now}`, { timeout: 20_000 })
  await expect(page.locator('crombolo-change-page')).toContainText('Published today')
  expect(await titleOf(page, pages[0] as string)).toBe(`${now} title`)

  await page.getByRole('link', { name: 'Back to Changes' }).click()
  await expect(section(page, 'Published').getByText(now, { exact: true })).toBeVisible()
  await openChange(page, later)
  await scheduling(page)
    .getByRole('group', { name: 'Publish', exact: true })
    .getByLabel('At a time')
    .check()
  await scheduling(page).getByLabel('Publish, date').fill('2090-01-02')
  await scheduling(page).getByLabel('Publish, time').fill('08:00')
  await scheduling(page).getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(scheduling(page)).toContainText('2 Jan 2090, 08:00', { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Edit in workspace' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to Changes' }).click()
  await expect(
    section(page, 'Scheduled').getByRole('listitem').filter({ hasText: later }),
  ).toContainText('2 Jan 2090, 08:00')

  await openChange(page, work)
  await page.getByRole('button', { name: 'Edit in workspace' }).click()
  await expect(page).toHaveURL(/content\/workspaces\?workspace=[0-9a-f-]+/, { timeout: 20_000 })
  await expect(workspaceSwitch(page)).toContainText(work, { timeout: 20_000 })
  await openList(page)
  await expect(rowOf(page, work)).toContainText('Workspace · 1 page edited')
  await rowOf(page, work).getByRole('link', { name: work }).click()
  await expect(page).toHaveURL(/content\/workspaces\?workspace=[0-9a-f-]+/)
})

test('a change from another site is applied from its page, its conflict settled there', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const name = `Theirs ${word}`
  await signIn(page)
  const key = await publishedPage(page, `Page ${name}`)
  await change(page, { name, page: key, title: 'Their title', from: 'staging.example' })
  const mains = `Mains ${word}`
  await change(page, { name: mains, page: key, title: 'Main title' })

  await page.goto('/crombolo/section/content/changes')
  await settle(page)
  await openChange(page, mains)
  await publishNow(page)
  await expect(section(page, 'What it changed')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('link', { name: 'Back to Changes' }).click()

  await expect(rowOf(page, name)).toContainText('staging.example')
  await openChange(page, name)
  const apply = scheduling(page).getByRole('button', { name: 'Apply', exact: true })
  await expect(scheduling(page)).toContainText('Resolve 1 conflict first.', { timeout: 20_000 })
  await expect(apply).toBeDisabled()
  await section(page, 'Conflicts').getByRole('button', { name: "Keep the change's" }).click()
  await expect(section(page, 'Conflicts')).toContainText("Resolved: kept the change's.", {
    timeout: 20_000,
  })
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect(section(page, 'What it changed')).toContainText(`Page ${name}`, { timeout: 20_000 })
  expect(await titleOf(page, key)).toBe('Their title')
})

test('a change made here keeps its conflict with Main on its own page, and is published settled', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const [name, mains] = [`Ours ${word}`, `Mains ${word}`]
  await signIn(page)
  const key = await publishedPage(page, `Page ${name}`)
  await change(page, { name, page: key, title: 'Our title' })
  await change(page, { name: mains, page: key, title: 'Main title' })

  await page.goto('/crombolo/section/content/changes')
  await settle(page)
  await openChange(page, mains)
  await publishNow(page)
  await expect(section(page, 'What it changed')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('link', { name: 'Back to Changes' }).click()

  await openChange(page, name)
  await expect(scheduling(page)).toContainText('Conflicts with Main', { timeout: 20_000 })
  await expect(scheduling(page)).toContainText('Our title')
  await expect(scheduling(page)).toContainText('Main title')
  await expect(page.getByRole('button', { name: 'Edit in workspace' })).toBeVisible()
  await scheduling(page).getByRole('button', { name: "Keep the change's" }).click()
  await expect(scheduling(page)).toContainText("Resolved: kept the change's.", { timeout: 20_000 })
  await publishNow(page)
  await expect(section(page, 'What it changed')).toContainText(`Page ${name}`, { timeout: 20_000 })
  expect(await titleOf(page, key)).toBe('Our title')
})

test('a scheduled change shows its conflict, and what to do first', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const [name, mains] = [`Timed ${word}`, `Mains ${word}`]
  await signIn(page)
  const key = await publishedPage(page, `Page ${name}`)
  await change(page, { name, page: key, title: 'Our title' })
  await change(page, { name: mains, page: key, title: 'Main title' })
  const { items } = (await (
    await page.request.get('/crombolo/crombolo/api/workspaces')
  ).json()) as { items: Array<{ key: string; name: string }> }
  const keyed = (called: string) => items.find((one) => one.name === called)?.key as string
  const timed = await page.request.post(
    `/crombolo/crombolo/api/workspaces/${keyed(name)}/publish`,
    { data: { at: new Date(Date.now() + 86_400_000).toISOString() } },
  )
  expect(timed.status(), await timed.text()).toBe(200)
  await publishWorkspace(page, keyed(mains), ['scheduled'])

  await page.goto('/crombolo/section/content/changes')
  await settle(page)
  await openChange(page, name)
  await expect(scheduling(page)).toContainText('Main title', { timeout: 20_000 })
  await expect(scheduling(page)).toContainText('Scheduled. Unschedule it to resolve this.')
  const keep = scheduling(page).getByRole('button', { name: "Keep the change's" })
  await expect(keep).toHaveCount(0)
  await scheduling(page).getByRole('button', { name: 'Unschedule' }).click()
  await keep.click({ timeout: 20_000 })
  await expect(scheduling(page)).toContainText("Resolved: kept the change's.", { timeout: 20_000 })
})
