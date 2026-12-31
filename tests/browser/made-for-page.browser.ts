/**
 * Story 1118: from a page in Main, *Unpublish…* takes it down at a time and *Publish…* puts it up
 * now until a time, each a change with no workspace; *In workspaces* leads to it and to a workspace. Story 1211: someone who may not publish the page requests either.
 */
import type { Page } from '@playwright/test'
import {
  editInWorkspace,
  expect,
  openAction,
  scheduling,
  settle,
  showInTree,
  signIn,
  test,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const NOISE = ['provideAt is not a function', 'Tree context is not set', 'repository is missing']

const word = () => Math.random().toString(36).slice(2, 7)

async function publishedPage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const live = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(live.status()).toBeLessThan(300)
  return key
}

const stateOf = async (page: Page, key: string) =>
  (
    (await (await page.request.get(`${API}/document/${key}`)).json()) as {
      variants: Array<{ state: string }>
    }
  ).variants[0]?.state

const footer = (page: Page, name: string) =>
  page.locator('umb-workspace-footer').getByRole('button', { name, exact: true })
const inWorkspaces = (page: Page) => page.getByRole('region', { name: 'In workspaces' })
const openPage = async (page: Page, key: string) => {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await expect(editInWorkspace(page)).toBeVisible({ timeout: 30_000 })
}
const changePage = (page: Page) => page.locator('crombolo-change-page')

test('a live page is taken down at a time from Main, and put up again now until a time', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const name = `Summer offer ${word()}`
  const key = await publishedPage(page, name)
  await openPage(page, key)
  await expect(footer(page, 'Publish…')).toHaveCount(0)
  await expect(inWorkspaces(page)).toHaveCount(0)

  await footer(page, 'Unpublish…').click()
  await expect(changePage(page).locator('h1')).toHaveText(name, { timeout: 30_000 })
  await expect(page.getByRole('region', { name: 'What it changes' })).toContainText('Unpublished')
  await scheduling(page).getByLabel('At a time').check()
  await scheduling(page).getByLabel('Unpublish, date').fill('2090-01-31')
  await scheduling(page).getByLabel('Unpublish, time').fill('18:00')
  for (const box of await scheduling(page).getByRole('checkbox').all()) await box.check()
  await scheduling(page).getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(scheduling(page)).toContainText('31 Jan 2090, 18:00', { timeout: 20_000 })
  expect(await stateOf(page, key)).toBe('Published')

  await page.getByRole('link', { name: `Back to ${name}` }).click()
  await expect(inWorkspaces(page)).toContainText('Unpublished · You', { timeout: 30_000 })
  await expect(inWorkspaces(page)).toContainText('Scheduled')
  await expect(inWorkspaces(page)).toContainText('31 Jan 2090, 18:00')
  await inWorkspaces(page)
    .getByRole('link', { name: `Open: ${name}` })
    .click()
  await scheduling(page).getByRole('button', { name: 'Unschedule' }).click()
  await scheduling(page).getByRole('button', { name: 'Unpublish', exact: true }).click()
  await expect.poll(() => stateOf(page, key), { timeout: 30_000 }).toBe('Draft')

  await openPage(page, key)
  await expect(footer(page, 'Unpublish…')).toHaveCount(0)
  await footer(page, 'Publish…').click()
  await expect(page.getByRole('region', { name: 'What it changes' })).toContainText(
    'Brought back',
    { timeout: 30_000 },
  )
  const until = scheduling(page).getByRole('group', { name: 'Unpublish' })
  await expect(until.getByLabel('No time')).toBeChecked()
  await until.getByLabel('At a time').check()
  await scheduling(page).getByLabel('Unpublish, date').fill('2090-02-28')
  await scheduling(page).getByLabel('Unpublish, time').fill('18:00')
  await scheduling(page).getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect.poll(() => stateOf(page, key), { timeout: 30_000 }).toBe('Published')

  await openPage(page, key)
  await expect(inWorkspaces(page)).toContainText('28 Feb 2090, 18:00', { timeout: 30_000 })
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('the page’s menu in the tree has the same, and a workspace that changes it is opened', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const at = word()
  const name = `Prices ${at}`
  const key = await publishedPage(page, name)
  const opened = await page.request.post(WORKSPACES, { data: { name: `Spring ${at}` } })
  const headers = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const read = await page.request.get(`${API}/document/${key}`, { headers })
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': read.headers().etag ?? '' },
    data: {
      ...((await read.json()) as object),
      values: [{ alias: 'title', culture: null, segment: null, value: 'Spring prices' }],
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)

  await openPage(page, key)
  await showInTree(page, name)
  await openAction(page, name, 'UnpublishInMain', 'Document', 'Crombolo')
  await expect(changePage(page).locator('h1')).toHaveText(name, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Discard' }).click()
  await page.locator('dialog[open]').getByRole('button', { name: 'Discard' }).click()
  await expect(page.locator('crombolo-changes-list h1')).toBeVisible({ timeout: 30_000 })

  await openPage(page, key)
  await expect(inWorkspaces(page)).toContainText('Edited · You', { timeout: 30_000 })
  await inWorkspaces(page)
    .getByRole('button', { name: `Open: Spring ${at}` })
    .click()
  await expect(workspaceSwitch(page)).toContainText(`Spring ${at}`, { timeout: 30_000 })
  await expect(page.getByRole('textbox', { name: 'Field for Title' })).toHaveValue(
    'Spring prices',
    { timeout: 30_000 },
  )
  // Not said of the workspace the tab is in.
  await expect(inWorkspaces(page)).toHaveCount(0)
})

/** Someone in the built-in group with this alias. */
async function someoneIn(page: Page, alias: string) {
  const { items } = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<{ id: string; alias: string }>
  }
  const email = `${word()}@example.com`
  const created = await page.request.post(`${API}/user`, {
    data: {
      kind: 'Default',
      email,
      userName: email,
      name: `Maya ${word()}`,
      userGroupIds: [{ id: items.find((group) => group.alias === alias)?.id }],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${key}/reset-password`)
  ).json()) as { resetPassword: string }
  return { login: email, password: resetPassword }
}

test('someone who may not publish a page requests it, and someone who may has the buttons as they were', async ({
  page,
  browser,
  diagnostics,
}) => {
  test.setTimeout(240_000)
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const name = `Autumn offer ${word()}`
  const key = await publishedPage(page, name)
  const writer = await someoneIn(page, 'writer')
  const maya = await (await browser.newContext()).newPage()
  diagnostics.attach(maya)
  await signIn(maya, writer)

  const makes = async (offered: string, asks: string, state: string) => {
    await openPage(maya, key)
    await expect(footer(maya, offered)).toBeVisible({ timeout: 30_000 })
    for (const other of ['Publish…', 'Unpublish…']) await expect(footer(maya, other)).toHaveCount(0)
    await footer(maya, offered).click()
    await expect(changePage(maya).locator('h1')).toHaveText(name, { timeout: 30_000 })
    await expect(
      scheduling(maya).getByRole('button', { name: /^(Publish|Unpublish)$/ }),
    ).toHaveCount(0)
    const asking = maya.getByRole('region', { name: 'Notifications' })
    await asking.getByRole('button', { name: asks, exact: true }).click({ timeout: 30_000 })
    await expect(asking.getByRole('button', { name: 'Withdraw' })).toBeVisible()
    expect(await stateOf(page, key)).toBe(state)
    return new URL(maya.url()).searchParams.get('change') as string
  }
  const publishes = async (change: string, part: string, state: string) => {
    await page.goto(`/crombolo/section/content/changes?change=${change}`)
    await settle(page)
    for (const box of await scheduling(page).getByRole('checkbox').all()) await box.check()
    await scheduling(page).getByRole('button', { name: part, exact: true }).click()
    await expect.poll(() => stateOf(page, key), { timeout: 30_000 }).toBe(state)
  }

  await openPage(page, key)
  await expect(footer(page, 'Unpublish…')).toBeVisible({ timeout: 30_000 })
  await expect(footer(page, 'Request to unpublish…')).toHaveCount(0)
  const down = await makes('Request to unpublish…', 'Request to unpublish', 'Published')
  await publishes(down, 'Unpublish', 'Draft')

  await openPage(page, key)
  await expect(footer(page, 'Publish…')).toBeVisible({ timeout: 30_000 })
  await expect(footer(page, 'Request to publish…')).toHaveCount(0)
  const up = await makes('Request to publish…', 'Request to publish', 'Draft')
  await publishes(up, 'Publish', 'Published')

  // Everywhere else their own workspace is offered to be published, too.
  const at = `Autumn ${word()}`
  const opened = await maya.request.post(WORKSPACES, { data: { name: at } })
  const workspace = ((await opened.json()) as { key: string }).key
  await maya.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    { key: workspace, name: at },
  )
  await maya.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(maya)
  await maya.getByRole('textbox', { name: 'Field for Title' }).fill('Autumn prices')
  await footer(maya, 'Save').click()
  await expect(maya.locator('crombolo-saved-in')).toContainText(`Saved to ${at}`, {
    timeout: 30_000,
  })
  await expect(
    maya.locator('crombolo-saved-in').getByRole('button', { name: 'Request to publish…' }),
  ).toBeVisible()
  await workspaceSwitch(maya).click()
  await expect(maya.getByRole('menuitem', { name: 'Request to publish (1)' })).toBeVisible()
  await maya.goto('/crombolo/section/content/workspaces?workspace=main')
  await settle(maya)
  await expect(maya.getByRole('button', { name: `Request to publish ${at}` })).toBeVisible({
    timeout: 30_000,
  })
  await maya.context().close()
})

test('a page in two languages asks which, and has both buttons once one is down', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const language = await page.request.post(`${API}/language`, {
    data: {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    },
  })
  expect([201, 400]).toContain(language.status())
  const types = (await (
    await page.request.get(`${API}/tree/document-type/root?take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Tickets ${word()}`
  const both = ['en-US', 'da-DK']
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Variant page')?.id },
      template: null,
      parent: null,
      values: both.map((culture) => ({ alias: 'title', culture, segment: null, value: name })),
      variants: both.map((culture) => ({ culture, segment: null, name })),
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const live = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: both.map((culture) => ({ culture })) },
  })
  expect(live.status()).toBeLessThan(300)
  const danish = async () =>
    (
      (await (await page.request.get(`${API}/document/${key}`)).json()) as {
        variants: Array<{ culture: string; state: string }>
      }
    ).variants.find(({ culture }) => culture === 'da-DK')?.state
  const dialog = page.locator('uui-modal-dialog')
  const pickDanish = async () => {
    await expect(dialog.getByText('Danish')).toBeVisible({ timeout: 30_000 })
    const english = dialog.locator('uui-menu-item').filter({ hasText: 'English' })
    const other = dialog.locator('uui-menu-item').filter({ hasText: 'Danish' })
    if ((await english.count()) > 0 && (await english.getAttribute('selected')) !== null)
      await english.click()
    if ((await other.getAttribute('selected')) === null) await other.click()
  }

  await openPage(page, key)
  await expect(footer(page, 'Publish…')).toHaveCount(0)
  await footer(page, 'Unpublish…').click()
  await pickDanish()
  await dialog.getByRole('button', { name: 'Unpublish', exact: true }).click()
  await expect(changePage(page).locator('h1')).toHaveText(name, { timeout: 30_000 })
  for (const box of await scheduling(page).getByRole('checkbox').all()) await box.check()
  await scheduling(page).getByRole('button', { name: 'Unpublish', exact: true }).click()
  await expect.poll(danish, { timeout: 30_000 }).toBe('Draft')

  await openPage(page, key)
  await expect(footer(page, 'Unpublish…')).toBeVisible()
  await footer(page, 'Publish…').click()
  await expect(dialog).toContainText('Which languages?', { timeout: 30_000 })
  await expect(dialog.getByText('English')).toHaveCount(0)
  await pickDanish()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('region', { name: 'What it changes' })).toContainText(
    'Brought back',
    { timeout: 30_000 },
  )
})
