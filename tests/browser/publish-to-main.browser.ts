/**
 * Story 703: where Main takes changes only by a merge, publishing a page no workflow covers goes
 * to Main in one step. With one merge choice declared the button is split, its menu the choice's
 * options; with none it reads *Publish to Main*. Save alone falls back to the prompt, titled
 * *New workspace* with its reason; a failed merge leaves the change in its workspace, switched
 * to, saying why.
 */
import type { Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  expect,
  MERGE_ONLY_FAILING_PAGE,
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
  const action = page.locator('umb-workspace-action').filter({ has: main })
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

test('Save alone falls back to the prompt, titled New workspace with its reason', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signInTo(page, MERGE_ONLY_PLAIN_URL)
  const { key, title } = await openPage(page, MERGE_ONLY_PLAIN_URL, MERGE_ONLY_FAILING_PAGE)
  // The save Main refuses is what opens the prompt.
  diagnostics.allowed.push(
    `409 PUT ${API}/document/${key} `,
    `${API}/document/${key})`,
    'UmbTryExecuteController',
  )
  await title.fill('A draft')
  await page
    .locator('umb-workspace-footer')
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  const prompt = page.getByRole('dialog', { name: 'New workspace' })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await expect(prompt.getByRole('status')).toHaveText(
    'Main takes changes only by a merge, so this change needs a new workspace.',
  )
  await expect(prompt.getByRole('textbox', { name: 'Workspace' })).toHaveValue(
    MERGE_ONLY_FAILING_PAGE,
  )
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(prompt).toBeHidden()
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
