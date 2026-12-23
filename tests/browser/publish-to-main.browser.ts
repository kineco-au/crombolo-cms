/**
 * Story 703: where Main takes changes only by a merge, publishing a page no workflow covers goes
 * to Main in one step. With one merge choice declared the button is split, its menu the choice's
 * options; with none it reads *Publish to Main*. Story 716: Save holds *Save as new workspace*
 * and *Save into workspace*, for an administrator too; a failed merge leaves the change in its workspace, switched
 * to, saying why. Story 778: its menu also schedules, publishes the pages below and unpublishes.
 */
import type { Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  expect,
  MERGE_ONLY_FAILING_PAGE,
  MERGE_ONLY_MENU_CHILD,
  MERGE_ONLY_MENU_PAGE,
  MERGE_ONLY_PAGE,
  MERGE_ONLY_PLAIN_URL,
  MERGE_ONLY_URL,
  settle,
  test,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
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

test('with one merge choice, Publish is a split button whose menu picks the option, and the tab stays in Main', async ({
  page,
}) => {
  await signInTo(page, MERGE_ONLY_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_URL, MERGE_ONLY_PAGE)
  const main = page.getByTestId(ACTION)
  await expect(main).toHaveText('Publish now')
  await expect(page.getByTestId(UMBRACO_ACTION)).toHaveCount(0)

  await title.fill('Mon–Fri 8:00–20:00')
  const action = page.locator('crombolo-covered-action').filter({ has: main })
  await action.locator('umb-workspace-action-menu').getByRole('button').click()
  await expect(page.getByText('Publish now', { exact: true }).last()).toBeVisible()
  await page.getByText('Wait for the next release', { exact: true }).last().click()

  await expect
    .poll(() => titleIn(page, MERGE_ONLY_URL, key), { timeout: 30_000 })
    .toBe('Mon–Fri 8:00–20:00')
  await expect(workspaceSwitch(page)).toContainText('Main')
  const merged = (
    (await (await page.request.get(`${MERGE_ONLY_URL}${WORKSPACES}?all=true`)).json()) as {
      items: Array<{ name: string; state: string }>
    }
  ).items.filter((w) => w.name === MERGE_ONLY_PAGE)
  expect(merged.every((w) => w.state === 'merged')).toBe(true)
})

test('with no merge choice, it reads Publish to Main', async ({ page }) => {
  await signInTo(page, MERGE_ONLY_PLAIN_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_PLAIN_URL, MERGE_ONLY_PAGE)
  const button = page.getByTestId(ACTION)
  await expect(button).toHaveText('Publish to Main')
  await title.fill('Open every day')
  await button.click()
  await expect
    .poll(() => titleIn(page, MERGE_ONLY_PLAIN_URL, key), { timeout: 30_000 })
    .toBe('Open every day')
  await expect(workspaceSwitch(page)).toContainText('Main')
})

test('Save holds the two choices, with no plain Save even for an administrator (story 716)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signInTo(page, MERGE_ONLY_PLAIN_URL)
  const { title } = await openPage(page, MERGE_ONLY_PLAIN_URL, MERGE_ONLY_FAILING_PAGE)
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
})

test('a failed merge leaves the change in its workspace, switched to, saying why', async ({
  page,
  diagnostics,
}) => {
  await signInTo(page, MERGE_ONLY_PLAIN_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_PLAIN_URL, MERGE_ONLY_FAILING_PAGE)
  // The merge answers as it does when Main changed the page since.
  diagnostics.allowed.push('/merge')
  await page.route(/\/crombolo\/api\/workspaces\/[^/]+\/merge$/, (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        message: 'It cannot be merged as it is.',
        blockers: ['Main changed this page since'],
      }),
    }),
  )
  await title.fill('Closed on Mondays')
  await page.getByTestId(ACTION).click()
  await expect(workspaceSwitch(page)).toContainText(MERGE_ONLY_FAILING_PAGE, { timeout: 30_000 })
  await expect(
    page.getByText(
      'Not published to Main: Main changed this page since. Your change is kept here.',
    ),
  ).toBeVisible({ timeout: 30_000 })
  await page.unroute(/\/crombolo\/api\/workspaces\/[^/]+\/merge$/)
  const workspace = (
    (await (await page.request.get(`${MERGE_ONLY_PLAIN_URL}${WORKSPACES}`)).json()) as {
      items: Array<{ key: string; name: string; state: string }>
    }
  ).items.find((w) => w.name === MERGE_ONLY_FAILING_PAGE && w.state === 'open')?.key as string
  expect(await titleIn(page, MERGE_ONLY_PLAIN_URL, key, workspace)).toBe('Closed on Mondays')
  expect(await titleIn(page, MERGE_ONLY_PLAIN_URL, key)).toBe(MERGE_ONLY_FAILING_PAGE)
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

/** What each merge the page makes is sent with. */
function mergesOf(page: Page): Array<{ choices?: Record<string, string> }> {
  const sent: Array<{ choices?: Record<string, string> }> = []
  page.on('request', (request) => {
    if (/\/workspaces\/[^/]+\/merge$/.test(request.url())) sent.push(request.postDataJSON())
  })
  return sent
}

const inAnHour = () => {
  const at = new Date(Date.now() + 3_600_000)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

for (const [asks, site] of [
  ['asked the merge choice', MERGE_ONLY_URL],
  ['with nothing asked', MERGE_ONLY_PLAIN_URL],
] as const)
  test(`Schedule publish goes to Main in one step, ${asks}; cancelled, it leaves nothing (story 778)`, async ({
    page,
  }) => {
    await signInTo(page, site)
    const { key, title } = await openPage(page, site, MERGE_ONLY_MENU_PAGE)
    const merges = mergesOf(page)
    await title.fill('From Monday')
    await openMenu(page)
    await expect(button(page).getByRole('menuitem')).toHaveCount(site === MERGE_ONLY_URL ? 5 : 3)
    for (const name of [
      ...(site === MERGE_ONLY_URL ? ['Publish now', 'Wait for the next release'] : []),
      'Schedule publish',
      'Publish with descendants',
      'Unpublish',
    ])
      await expect(menuItem(page, name)).toBeVisible()
    await page.screenshot({ path: `output/publish-to-main-menu-${asks.split(' ')[0]}.png` })
    await menuItem(page, 'Schedule publish').click()
    const dialog = page.locator('umb-document-schedule-modal')
    await expect(dialog.locator('input[type="datetime-local"]').first()).toBeVisible({
      timeout: 30_000,
    })
    const radios = dialog.getByRole('radio')
    await expect(radios).toHaveCount(site === MERGE_ONLY_URL ? 2 : 0)
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => openWorkspaces(page, site), { timeout: 30_000 }).toEqual([])
    await expect(title).toHaveValue('From Monday')
    expect(merges).toEqual([])

    await openMenu(page)
    await menuItem(page, 'Schedule publish').click()
    await dialog.locator('input[type="datetime-local"]').first().fill(inAnHour())
    if (site === MERGE_ONLY_URL) {
      await expect(dialog.getByRole('group', { name: 'Release' })).toBeVisible()
      await expect(dialog.getByRole('radio', { name: 'Publish now' })).toBeChecked()
      await dialog.getByRole('radio', { name: 'Wait for the next release' }).check()
    }
    await page.screenshot({ path: `output/schedule-to-main-${asks.split(' ')[0]}.png` })
    await dialog.getByRole('button', { name: 'Schedule publish', exact: true }).click()
    await expect
      .poll(async () => (await variantOf(page, site, key)).scheduledPublishDate, {
        timeout: 30_000,
      })
      .not.toBeNull()
    expect(merges).toEqual([
      expect.objectContaining(
        site === MERGE_ONLY_URL ? { choices: { 'site.release': 'wait' } } : { accept: [] },
      ),
    ])
    await expect(workspaceSwitch(page)).toContainText('Main')
    expect(await titleIn(page, site, key)).toBe('From Monday')
  })

test('Publish with descendants, then Unpublish, go to Main in one step at the default (story 778)', async ({
  page,
}) => {
  const site = MERGE_ONLY_URL
  await signInTo(page, site)
  const { key, title } = await openPage(page, site, MERGE_ONLY_MENU_PAGE)
  const merges = mergesOf(page)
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
  expect(merges.some((m) => m.choices)).toBe(false)
  expect(await openWorkspaces(page, site)).toEqual([])
})
