/**
 * Story 703: where Main takes changes only from a workspace, publishing a page no workflow covers goes
 * to Main in one step, by *Publish to Main*. Story 716: Save holds *Save as new workspace*
 * and *Save into workspace*, for an administrator too; a failed merge leaves the change in its workspace, switched
 * to, saying why. Story 778: its menu also schedules, publishes the pages below and unpublishes.
 * Story 785: each is the one publishing request, watched here as the browser sends it.
 */
import type { Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  expect,
  expectSavedIn,
  MERGE_ONLY_FAILING_PAGE,
  MERGE_ONLY_MENU_CHILD,
  MERGE_ONLY_MENU_PAGE,
  MERGE_ONLY_PAGE,
  MERGE_ONLY_URL,
  settle,
  test,
  toasts,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const PUBLISHING = /\/crombolo\/api\/publishing\/([a-z-]+)$/

type Sent = { action: string; body: Record<string, unknown> }

/**
 * Story 785: each publishing request the tab sends, and every step the buttons sent before it:
 * a workspace opened, a write into one, a merge or a discard.
 */
function sentBy(page: Page) {
  const requests: Sent[] = []
  const steps: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    const action = PUBLISHING.exec(url.pathname)?.[1]
    if (action && request.method() === 'POST')
      requests.push({ action, body: request.postDataJSON() as Record<string, unknown> })
    const inWorkspace = request.headers()['crombolo-workspace']
    if (
      (url.pathname.endsWith(WORKSPACES) && request.method() === 'POST') ||
      /\/workspaces\/[^/]+\/merge$/.test(url.pathname) ||
      (/\/workspaces\/[^/]+$/.test(url.pathname) && request.method() === 'DELETE') ||
      (inWorkspace && request.method() !== 'GET' && url.pathname.includes(API))
    )
      steps.push(`${request.method()} ${url.pathname}`)
  })
  return {
    requests,
    steps,
    /** What each request asked: its action, and whether the pages below went too. */
    asked: () => requests.map((r) => ({ action: r.action, below: r.body.below === true })),
  }
}
const ACTION = 'workspace-action:Crombolo.WorkspaceAction.Document.PublishToMain'
const UMBRACO_ACTION = 'workspace-action:Umb.WorkspaceAction.Document.SaveAndPublish'

async function signInTo(page: Page, site: string) {
  // The suite waits for its first site alone; run by itself, this file is ahead of these two.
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

/** The page's key in Main, by its name. */
async function keyOf(page: Page, site: string, name: string) {
  const root = (await (
    await page.request.get(`${site}${API}/tree/document/root?skip=0&take=50`)
  ).json()) as { items: Array<{ id: string; variants: Array<{ name: string }> }> }
  return root.items.find((i) => i.variants[0]?.name === name)?.id as string
}

async function openPage(page: Page, site: string, name: string) {
  const key = await keyOf(page, site, name)
  await page.goto(`${site}/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  return { key, title }
}

const titleIn = async (page: Page, site: string, key: string, workspace?: string) =>
  (
    (await (
      await page.request.get(`${site}${API}/document/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as { values: Array<{ alias: string; value: unknown }> }
  ).values.find((v) => v.alias === 'title')?.value

test('Publish to Main takes the place of Save and publish, and the tab stays in Main', async ({
  page,
}) => {
  await signInTo(page, MERGE_ONLY_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_PAGE)
  const button = page.getByTestId(ACTION)
  await expect(button).toHaveText('Publish to Main')
  await expect(page.getByTestId(UMBRACO_ACTION)).toHaveCount(0)
  const sent = sentBy(page)
  await title.fill('Open every day')
  await button.click()
  // Story 792: one that goes live says only what it says now.
  await expect(toasts(page).filter({ hasText: /published/i })).toBeVisible({ timeout: 30_000 })
  await expect(toasts(page).filter({ hasText: 'Saved in' })).toHaveCount(0)
  await expect
    .poll(() => titleIn(page, MERGE_ONLY_URL, key), { timeout: 30_000 })
    .toBe('Open every day')
  await expect(workspaceSwitch(page)).toContainText('Main')
  // One request, with what is typed, and none of the steps it takes the place of.
  expect(sent.asked()).toEqual([{ action: 'publish', below: false }])
  const typed = sent.requests[0]?.body as {
    page: string
    values: { values: Array<{ alias: string; value: unknown }> }
  }
  expect(typed.page).toBe(key)
  expect(typed.values.values.find((v) => v.alias === 'title')?.value).toBe('Open every day')
  expect(sent.steps).toEqual([])
  await expect(title).toHaveValue('Open every day')
  const merged = (
    (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}?all=true`)).json()) as {
      items: Array<{ name: string; state: string }>
    }
  ).items.filter((w) => w.name === MERGE_ONLY_PAGE)
  expect(merged.every((w) => w.state === 'published')).toBe(true)
})

test('Save holds the two choices, with no plain Save even for an administrator (story 716)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signInTo(page, MERGE_ONLY_URL)
  const { title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_FAILING_PAGE)
  await title.fill('A draft')
  const save = page.getByTestId(
    'workspace-action:Crombolo.WorkspaceAction.Document.CoveredSaveMenu',
  )
  await expect(save).toBeVisible({ timeout: 30_000 })
  await save.click()
  await page.getByRole('menuitem', { name: 'Save as new workspace' }).click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(MERGE_ONLY_FAILING_PAGE)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(title).toHaveValue('A draft')
  await expect(toasts(page)).toHaveCount(0)
})

test('Save as new workspace saves what is typed there in one request, and the tab moves there (story 785)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signInTo(page, MERGE_ONLY_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_FAILING_PAGE)
  const sent = sentBy(page)
  await title.fill('Set aside')
  await page
    .getByTestId('workspace-action:Crombolo.WorkspaceAction.Document.CoveredSaveMenu')
    .click()
  await page.getByRole('menuitem', { name: 'Save as new workspace' }).click()
  const dialog = page.getByRole('dialog', { name: 'New workspace' })
  const name = `Aside ${Math.random().toString(36).slice(2, 7)}`
  await dialog.getByRole('textbox', { name: 'Name' }).fill(name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expectSavedIn(page, name)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })
  await expect(title).toHaveValue('Set aside', { timeout: 30_000 })
  expect(sent.asked()).toEqual([{ action: 'save-draft', below: false }])
  expect(sent.requests[0]?.body.into).toEqual({ name })
  expect(sent.steps).toEqual([])
  const workspace = (
    (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}`)).json()) as {
      items: Array<{ key: string; name: string; state: string }>
    }
  ).items.find((w) => w.name === name && w.state === 'open')?.key as string
  expect(await titleIn(page, MERGE_ONLY_URL, key, workspace)).toBe('Set aside')
  expect(await titleIn(page, MERGE_ONLY_URL, key)).toBe(MERGE_ONLY_FAILING_PAGE)
  const discarded = await page.request.delete(`${MERGE_ONLY_URL}${WORKSPACES}/${workspace}`)
  expect(discarded.ok(), await discarded.text()).toBe(true)
})

test('a failed merge leaves the change in its workspace, switched to, saying why', async ({
  page,
}) => {
  await signInTo(page, MERGE_ONLY_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_FAILING_PAGE)
  // Story 785: the request answers as it does when the merge finds Main changed the page since,
  // the change written in the workspace named after the page, which it keeps.
  const sent = sentBy(page)
  const publishing = /\/crombolo\/api\/publishing\/publish$/
  await page.route(publishing, async (route) => {
    const asked = route.request().postDataJSON() as Record<string, unknown>
    const kept = await route.fetch({
      url: route
        .request()
        .url()
        .replace(/publish$/, 'save-draft'),
      postData: JSON.stringify({
        page: asked.page,
        values: asked.values,
        into: { name: MERGE_ONLY_FAILING_PAGE },
      }),
    })
    const done = (await kept.json()) as { workspace: { key: string; name: string } }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        outcome: 'refused',
        stage: 'publish',
        reasons: ['Main changed this page since'],
        keptIn: done.workspace,
      }),
    })
  })
  await title.fill('Closed on Mondays')
  await page.getByTestId(ACTION).click()
  await expectSavedIn(page, MERGE_ONLY_FAILING_PAGE)
  await expect(workspaceSwitch(page)).toContainText(MERGE_ONLY_FAILING_PAGE, { timeout: 30_000 })
  await expect(
    page.getByText(
      'Not published to Main: Main changed this page since. Your change is kept here.',
    ),
  ).toBeVisible({ timeout: 30_000 })
  await page.unroute(publishing)
  expect(sent.asked()).toEqual([{ action: 'publish', below: false }])
  expect(sent.steps).toEqual([])
  const workspace = (
    (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}`)).json()) as {
      items: Array<{ key: string; name: string; state: string }>
    }
  ).items.find((w) => w.name === MERGE_ONLY_FAILING_PAGE && w.state === 'open')?.key as string
  expect(await titleIn(page, MERGE_ONLY_URL, key, workspace)).toBe('Closed on Mondays')
  expect(await titleIn(page, MERGE_ONLY_URL, key)).toBe(MERGE_ONLY_FAILING_PAGE)
})

/** What a request with no answer says: a save's own words for a lost connection. */
const lost = (page: Page) =>
  page.locator('uui-toast-notification').filter({ hasText: 'Connection lost' })

for (const [what, action] of [
  ['Publish to Main', 'publish'],
  ['Save as new workspace', 'save-draft'],
] as const)
  test(`${what}, its request cut off, says so and keeps what was typed (story 785)`, async ({
    page,
    diagnostics,
  }) => {
    diagnostics.allowed.push(
      'ERR_FAILED',
      'UmbTryExecuteController',
      'provideAt is not a function',
      'Tree context is not set',
    )
    await signInTo(page, MERGE_ONLY_URL)
    const { key, title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_PAGE)
    const was = await titleIn(page, MERGE_ONLY_URL, key)
    await page.route(new RegExp(`/crombolo/api/publishing/${action}$`), (route) => route.abort())
    await title.fill('Never arrived')
    if (action === 'publish') await page.getByTestId(ACTION).click()
    else {
      await page
        .getByTestId('workspace-action:Crombolo.WorkspaceAction.Document.CoveredSaveMenu')
        .click()
      await page.getByRole('menuitem', { name: 'Save as new workspace' }).click()
      const dialog = page.getByRole('dialog', { name: 'New workspace' })
      await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    }
    await expect(lost(page)).toHaveCount(1, { timeout: 30_000 })
    await expect(lost(page)).toContainText('it may have completed on the server')
    await expect(page.getByText('Your change is kept here.')).toHaveCount(0)
    await expect(title).toHaveValue('Never arrived')
    await expect(workspaceSwitch(page)).toContainText('Main')
    expect(await titleIn(page, MERGE_ONLY_URL, key)).toBe(was)
  })

/** The button with its menu, whichever of its labels shows. */
const button = (page: Page) =>
  page.locator('crombolo-covered-action').filter({ has: page.getByTestId(ACTION) })
const openMenu = (page: Page) =>
  button(page).locator('umb-workspace-action-menu').getByRole('button').click()
const menuItem = (page: Page, name: string) =>
  button(page).getByRole('menuitem', { name, exact: true })

type Variant = {
  state: string
  scheduledPublishDate: string | null
  scheduledUnpublishDate: string | null
}
const variantOf = async (page: Page, site: string, key: string) =>
  (
    (await (await page.request.get(`${site}${API}/document/${key}`)).json()) as {
      variants: Variant[]
    }
  ).variants[0] as Variant

const openWorkspaces = async (page: Page, site: string) =>
  (
    (await (await page.request.get(`${site}${WORKSPACES}`)).json()) as {
      items: Array<{ name: string; state: string }>
    }
  ).items.filter((w) => w.name === MERGE_ONLY_MENU_PAGE && w.state === 'open')

const inAnHour = () => {
  const at = new Date(Date.now() + 3_600_000)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

test('Schedule publish goes to Main in one step, asking only the times; cancelled, it leaves nothing (story 778)', async ({
  page,
}) => {
  const site = MERGE_ONLY_URL
  await signInTo(page, site)
  const { key, title } = await openPage(page, site, MERGE_ONLY_MENU_PAGE)
  const sent = sentBy(page)
  await title.fill('From Monday')
  await openMenu(page)
  await expect(button(page).getByRole('menuitem')).toHaveCount(3)
  for (const name of ['Schedule publish', 'Publish with descendants', 'Unpublish'])
    await expect(menuItem(page, name)).toBeVisible()
  await page.screenshot({ path: `output/publish-to-main-menu.png` })
  await menuItem(page, 'Schedule publish').click()
  const dialog = page.locator('umb-document-schedule-modal')
  await expect(dialog.locator('input[type="datetime-local"]').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(dialog.getByRole('radio')).toHaveCount(0)
  // Story 786: the place the dialog keeps for a question is empty and takes no room.
  expect(
    await dialog
      .locator('crombolo-schedule-question')
      .evaluateAll((all) =>
        all.map((one) => [one.matches(':defined'), one.childNodes.length, one.clientHeight]),
      ),
  ).toEqual([[false, 0, 0]])
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => openWorkspaces(page, site), { timeout: 30_000 }).toEqual([])
  await expect(title).toHaveValue('From Monday')
  expect(sent.requests).toEqual([])
  expect(sent.steps).toEqual([])

  await openMenu(page)
  await menuItem(page, 'Schedule publish').click()
  await dialog.locator('input[type="datetime-local"]').first().fill(inAnHour())
  await page.screenshot({ path: `output/schedule-to-main.png` })
  await dialog.getByRole('button', { name: 'Schedule publish', exact: true }).click()
  await expect
    .poll(async () => (await variantOf(page, site, key)).scheduledPublishDate, {
      timeout: 30_000,
    })
    .not.toBeNull()
  expect(sent.asked()).toEqual([{ action: 'schedule', below: false }])
  expect(sent.steps).toEqual([])
  await expect(workspaceSwitch(page)).toContainText('Main')
  expect(await titleIn(page, site, key)).toBe('From Monday')
})

test('Publish with descendants over a page a workflow covers keeps the change in its workspace, saying why (story 785)', async ({
  page,
  diagnostics,
}) => {
  const site = MERGE_ONLY_URL
  await signInTo(page, site)
  const { key, title } = await openPage(page, site, MERGE_ONLY_MENU_PAGE)
  const was = await titleIn(page, site, key)
  const sent = sentBy(page)
  const child = (
    (await (
      await page.request.get(`${site}${API}/tree/document/children?parentId=${key}&skip=0&take=10`)
    ).json()) as { items: Array<{ id: string }> }
  ).items[0]?.id as string
  const workflow = `${site}/crombolo/crombolo/api/approvals/workflows/below${child.slice(0, 8)}`
  const covered = await page.request.put(workflow, {
    data: {
      workflow: {
        alias: `below${child.slice(0, 8)}`,
        name: 'Closures check',
        appliesTo: { branches: [child], contentTypes: [] },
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
  expect(covered.ok(), await covered.text()).toBe(true)
  try {
    await title.fill('All month')
    await openMenu(page)
    await menuItem(page, 'Publish with descendants').click()
    const branch = page.locator('umb-document-publish-with-descendants-modal')
    await branch.locator('#includeUnpublishedDescendants').click()
    await branch.getByRole('button', { name: 'Publish with descendants', exact: true }).click()
    await expectSavedIn(page, MERGE_ONLY_MENU_PAGE)
    await expect(workspaceSwitch(page)).toContainText(MERGE_ONLY_MENU_PAGE, { timeout: 30_000 })
    await expect(
      page.getByText(
        'Not published to Main: A workflow covers this workspace: send it for approval. Your change is kept here.',
      ),
    ).toBeVisible({ timeout: 30_000 })
    await expect(title).toHaveValue('All month', { timeout: 30_000 })
    expect(sent.asked()).toEqual([{ action: 'publish', below: true }])
    expect(sent.requests[0]?.body.send).toBe(false)
    expect(sent.steps).toEqual([])
    expect(await titleIn(page, site, key)).toBe(was)
    const kept = (
      (await (await page.request.get(`${site}${WORKSPACES}`)).json()) as {
        items: Array<{ key: string; name: string; state: string; sent?: unknown }>
      }
    ).items.filter((w) => w.name === MERGE_ONLY_MENU_PAGE && w.state === 'open')
    expect(kept.map((w) => Boolean(w.sent))).toEqual([false])
    // What the page still asks for in the workspace answers 404 once it is gone.
    await settle(page)
    diagnostics.allowed.push(`${WORKSPACES}/${kept[0]?.key}/`)
    const discarded = await page.request.delete(`${site}${WORKSPACES}/${kept[0]?.key}`)
    expect(discarded.ok(), await discarded.text()).toBe(true)
  } finally {
    await page.request.delete(workflow, { data: { accept: ['workflow-requests-withdrawn'] } })
  }
})

test('Publish with descendants, then Unpublish, go to Main in one step (story 778)', async ({
  page,
  diagnostics,
}) => {
  // The page's live version, asked for as it is taken down.
  diagnostics.allowed.push('/published')
  const site = MERGE_ONLY_URL
  await signInTo(page, site)
  const { key, title } = await openPage(page, site, MERGE_ONLY_MENU_PAGE)
  const sent = sentBy(page)
  const below = (
    (await (
      await page.request.get(`${site}${API}/tree/document/children?parentId=${key}&skip=0&take=10`)
    ).json()) as { items: Array<{ id: string; variants: Array<{ name: string }> }> }
  ).items.find((i) => i.variants[0]?.name === MERGE_ONLY_MENU_CHILD)?.id as string
  expect((await variantOf(page, site, below)).state).toBe('Draft')

  await title.fill('All week')
  await openMenu(page)
  await menuItem(page, 'Publish with descendants').click()
  const branch = page.locator('umb-document-publish-with-descendants-modal')
  await branch.locator('#includeUnpublishedDescendants').click()
  await branch.getByRole('button', { name: 'Publish with descendants', exact: true }).click()
  await expect
    .poll(async () => (await variantOf(page, site, below)).state, { timeout: 30_000 })
    .toBe('Published')
  expect(await titleIn(page, site, key)).toBe('All week')
  await expect(workspaceSwitch(page)).toContainText('Main')

  await settle(page)
  await openMenu(page)
  await menuItem(page, 'Unpublish').click()
  await page
    .locator('umb-content-unpublish-modal')
    .getByRole('button', { name: 'Unpublish', exact: true })
    .click()
  await expect
    .poll(async () => (await variantOf(page, site, key)).state, { timeout: 30_000 })
    .toBe('Draft')
  await expect(workspaceSwitch(page)).toContainText('Main')
  // Only with descendants do the pages below go, and with them the drafts Main holds of them.
  expect(sent.asked()).toEqual([
    { action: 'publish', below: true },
    { action: 'unpublish', below: false },
  ])
  expect(sent.requests[0]?.body.includeUnpublished).toBe(true)
  expect(sent.steps).toEqual([])
  expect(await openWorkspaces(page, site)).toEqual([])
})
