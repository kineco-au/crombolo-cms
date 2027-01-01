/**
 * Story 024's exit: every action in a page's action menu, done through its dialog
 * in the real backoffice, with the outcome checked through the API. What a workspace
 * holds is done in one; hostnames, notifications and the recycle bin are Main's.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  expectSavedIn,
  inMain,
  modalButton,
  openAction,
  publishWorkspace,
  saveInWorkspace,
  settle,
  signIn,
  test,
  workInMain,
  workInWorkspace,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'

/** The suite shares one site, so every test names its pages uniquely. */
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

type Headers = Record<string, string>

async function api<T>(page: Page, path: string, headers: Headers = {}): Promise<T> {
  const response = await page.request.get(`${API}${path}`, { headers })
  expect(response.status(), path).toBe(200)
  return (await response.json()) as T
}

/** A page made in a workspace through the API, as the create dialog would. */
async function createPage(
  page: Page,
  name: string,
  headers: Headers,
  parent: string | null = null,
) {
  const types = await api<{ items: Array<{ id: string; name: string }> }>(
    page,
    '/document-type/allowed-at-root?skip=0&take=10',
  )
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const detail = await api<{ defaultTemplate: { id: string } | null }>(
    page,
    `/document-type/${type.id}`,
  )
  const response = await page.request.post(`${API}/document`, {
    headers,
    data: {
      documentType: { id: type.id },
      template: detail.defaultTemplate,
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(response.status()).toBe(201)
  return response.headers()['umb-generated-resource'] as string
}

/** One made that way and published, so in Main. */
const livePage = (page: Page, name: string) =>
  inMain(page, (headers) => createPage(page, name, headers))

/**
 * Opens the Content section afresh. Pages made through the API after sign-in
 * are not in the tree the backoffice already loaded, and switching to a section
 * that is already open does not reload it.
 */
async function showContent(page: Page) {
  await page.goto('/crombolo/section/content')
  await settle(page)
}

test('the page action menu: notifications, hostnames, blueprint, duplicate, move and sort', async ({
  page,
}) => {
  const HOME = unique('Home')
  await signIn(page)
  const home = await inMain(page, async (headers) => {
    const made = await createPage(page, HOME, headers)
    await createPage(page, 'Bravo', headers, made)
    await createPage(page, 'Alpha', headers, made)
    return made
  })
  await showContent(page)

  await openAction(page, HOME, 'Notifications')
  await page.locator('uui-toggle').filter({ hasText: 'Publish' }).click()
  await modalButton(page, 'Save').click()
  await expect
    .poll(async () =>
      (
        await api<Array<{ alias: string; subscribed: boolean }>>(
          page,
          `/document/${home}/notifications`,
        )
      )
        .filter((n) => n.subscribed)
        .map((n) => n.alias),
    )
    .toEqual(['publish'])

  await openAction(page, HOME, 'CultureAndHostnames')
  await modalButton(page, 'Add new hostname').click()
  // The dialog focuses the new row's hostname, and reads it on change (blur)
  // Hostnames are unique site-wide, so every run uses its own
  const HOSTNAME = `${HOME.split(' ')[1]}.example.test`
  await page.keyboard.type(HOSTNAME)
  await page.keyboard.press('Tab')
  await modalButton(page, 'Save').click()
  await expect
    .poll(
      async () =>
        (await api<{ domains: Array<{ domainName: string }> }>(page, `/document/${home}/domains`))
          .domains,
    )
    .toEqual([expect.objectContaining({ domainName: HOSTNAME })])

  const workspace = await workInWorkspace(page)
  const { headers } = workspace
  await showContent(page)
  await openAction(page, HOME, 'CreateBlueprint')
  await page.locator('uui-modal-sidebar').last().getByText('Document Blueprints').click()
  await modalButton(page, 'Save').click()
  const blueprint = async () =>
    (
      await api<{ items: Array<{ id: string; name: string }> }>(
        page,
        '/tree/document-blueprint/root?skip=0&take=100',
        headers,
      )
    ).items.find((b) => b.name === HOME)?.id
  await expect.poll(blueprint).toBeDefined()

  await openAction(page, HOME, 'DuplicateTo')
  await page.locator('uui-modal-sidebar').last().getByText('Content', { exact: true }).click()
  await modalButton(page, 'Copy').click()
  await expect(
    page.locator('umb-menu-item-tree-default').filter({ hasText: `${HOME} (1)` }),
  ).toBeVisible()

  await openAction(page, `${HOME} (1)`, 'MoveTo')
  await page.locator('uui-modal-sidebar').last().getByText(HOME, { exact: true }).click()
  await modalButton(page, /^(Move|Choose)$/).click()
  await expect
    .poll(
      async () =>
        (
          await api<{ total: number }>(
            page,
            `/tree/document/children?parentId=${home}&skip=0&take=10`,
            headers,
          )
        ).total,
    )
    .toBe(3)

  // A workspace's tree keeps Main's order until it is published.
  await openAction(page, HOME, 'SortChildrenOf')
  await page.locator('uui-modal-sidebar').last().getByText('Name', { exact: true }).click()
  const sorted = page.waitForResponse((r) => r.url().endsWith('/document/sort'))
  await modalButton(page, 'Sort').click()
  expect((await sorted).ok()).toBe(true)
  await publishWorkspace(page, workspace)
  const { items } = await api<{ items: Array<{ variants: Array<{ name: string }> }> }>(
    page,
    `/tree/document/children?parentId=${home}&skip=0&take=10`,
  )
  expect(items.map((i) => i.variants[0]?.name)).toEqual(['Alpha', 'Bravo', `${HOME} (1)`])
})

test('the page action menu: unpublish, public access, and the recycle bin', async ({
  page,
  diagnostics,
}) => {
  // Cancelling a dialog rejects its action, which the client logs as an error
  diagnostics.allowed.push(
    'Error executing action: {type: close}',
    'Error executing action: undefined',
  )
  const HOME = unique('Home')
  await signIn(page)
  const home = await livePage(page, HOME)
  const workspace = await workInWorkspace(page)
  const { headers } = workspace
  await showContent(page)
  const state = async () =>
    (await api<{ variants: Array<{ state: string }> }>(page, `/document/${home}`, headers))
      .variants[0]?.state

  expect(await state()).not.toBe('Draft')
  await openAction(page, HOME, 'Unpublish')
  await page.screenshot({ path: 'output/unpublish.png' })
  await modalButton(page, 'Unpublish').click()
  await expect.poll(state).toBe('Draft')

  // Public access opens ready to create a rule; this site has no groups to pick
  await openAction(page, HOME, 'PublicAccess')
  await page
    .locator('uui-modal-sidebar')
    .last()
    .getByText('Group based protection')
    .filter({ visible: true })
    .last()
    .click()
  await page.screenshot({ path: 'output/public-access.png' })
  await modalButton(page, 'Cancel').click()

  const trashed = page.waitForResponse((r) => r.url().endsWith('/move-to-recycle-bin'))
  await openAction(page, HOME, 'RecycleBin.Trash')
  await page.locator('uui-modal-dialog').last().getByRole('button', { name: /Trash/ }).click()
  expect((await trashed).ok()).toBe(true)

  // In Main's bin, once published: restore it, trash it again, then delete it for good.
  // The tab leaves the workspace first, as one that is published under it loads itself again.
  const list = page.locator('crombolo-recycle-bin-list')
  const bar = (name: string) =>
    page.locator('umb-workspace-footer').getByRole('button', { name, exact: true })
  const openBin = async () => {
    await page.goto('/crombolo/section/content/workspace/document-recycle-bin-root')
    await settle(page)
  }
  await workInMain(page)
  await openBin()
  await publishWorkspace(page, workspace)
  expect((await api<{ isTrashed: boolean }>(page, `/document/${home}`)).isTrashed).toBe(true)
  await openBin()
  await list.getByRole('link', { name: HOME }).click()
  await bar('Restore').click({ timeout: 30_000 })
  await modalButton(page, 'Restore').click()
  await expect
    .poll(async () => (await api<{ isTrashed: boolean }>(page, `/document/${home}`)).isTrashed)
    .toBe(false)

  // Trashed again, then deleted from the bin
  await inMain(page, (headers) =>
    page.request.put(`${API}/document/${home}/move-to-recycle-bin`, { headers, data: {} }),
  )
  await openBin()
  await list.getByRole('link', { name: HOME }).click()
  await bar('Delete').click({ timeout: 30_000 })
  await page
    .locator('uui-modal-dialog')
    .last()
    .getByRole('button', { name: /Delete/ })
    .click()
  await expect
    .poll(async () => (await page.request.get(`${API}/document/${home}`)).status())
    .toBe(404)

  // Emptying the bin removes whatever is left in it
  const other = await inMain(page, (headers) => createPage(page, 'Other', headers))
  await inMain(page, async (headers) => {
    const binned = await page.request.put(`${API}/document/${other}/move-to-recycle-bin`, {
      headers,
      data: {},
    })
    expect(binned.ok(), await binned.text()).toBe(true)
  })
  await openBin()
  await list.getByRole('button', { name: 'Empty' }).click()
  await page
    .locator('uui-modal-dialog')
    .last()
    .getByRole('button', { name: /Empty|Delete/ })
    .click()
  await expect
    .poll(
      async () =>
        (await api<{ total: number }>(page, '/recycle-bin/document/root?skip=0&take=10')).total,
    )
    .toBe(0)
})

test('a page others use to sign in is not trashed, and says which use it (story 816)', async ({
  page,
  diagnostics,
}) => {
  await signIn(page)
  const [LOGIN, MEMBERS] = [unique('Sign in'), unique('Members')]
  const login = await livePage(page, LOGIN)
  const members = await livePage(page, MEMBERS)
  const group = unique('Subscribers')
  expect((await page.request.post(`${API}/member-group`, { data: { name: group } })).status()).toBe(
    201,
  )
  const set = await inMain(page, (headers) =>
    page.request.post(`${API}/document/${members}/public-access`, {
      headers,
      data: {
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: login },
        errorDocument: { id: login },
      },
    }),
  )
  expect(set.ok(), await set.text()).toBe(true)
  const { headers } = await workInWorkspace(page)
  await showContent(page)

  // Refused on purpose, which the browser and the back office log.
  diagnostics.allowed.push('409', 'Used as the sign-in or no-access page of')
  await openAction(page, LOGIN, 'RecycleBin.Trash')
  await page.locator('uui-modal-dialog').last().getByRole('button', { name: /Trash/ }).click()
  await expect(
    page.locator('uui-toast-notification').filter({
      hasText: `Used as the sign-in or no-access page of "${MEMBERS}". Give that page another first.`,
    }),
  ).toBeVisible()
  expect((await api<{ isTrashed: boolean }>(page, `/document/${login}`, headers)).isTrashed).toBe(
    false,
  )

  await inMain(page, async (headers) => {
    await page.request.delete(`${API}/document/${members}`, { headers })
    const gone = await page.request.delete(`${API}/document/${login}`, { headers })
    expect(gone.status(), await gone.text()).toBe(200)
  })
})

test('save and preview opens the preview app, framing the draft', async ({ page }) => {
  const HOME = unique('Home')
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const home = await createPage(page, HOME, workspace.headers)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${home}`)
  await page.locator('umb-property-editor-ui-text-box #input').first().fill('Draft for preview')
  await saveInWorkspace(page).click()
  await expectSavedIn(page, workspace.name)

  const popup = page.waitForEvent('popup')
  await page.getByTestId('workspace-action:Umb.WorkspaceAction.Document.SaveAndPreview').click()
  const preview = await popup
  await expect(preview).toHaveURL(new RegExp(`/crombolo/preview\\?id=${home}`))
  const frame = preview.frameLocator('iframe')
  await expect(frame.locator('body')).toContainText('Draft for preview', { timeout: 15_000 })
  await preview.screenshot({ path: 'output/preview.png' })
})

test('without e-mail, the notifications dialog says so and its choices are disabled', async ({
  page,
}) => {
  // The suite's site delivers to the console; this answers as a site with no e-mail does.
  await page.route('**/crombolo/api/email', (route) =>
    route.fulfill({
      json: {
        available: false,
        provider: null,
        reason: 'No e-mail provider is configured.',
        affects: [],
        canSendUserLinks: false,
        canSendNotifications: false,
      },
    }),
  )
  const QUIET = unique('Quiet')
  await signIn(page)
  await livePage(page, QUIET)
  await showContent(page)
  await openAction(page, QUIET, 'Notifications')
  const dialog = page.locator('umb-document-notifications-modal')
  await expect(dialog.getByText("can't send e-mail yet")).toBeVisible()
  await expect
    .poll(() =>
      dialog
        .locator('uui-toggle')
        .evaluateAll(
          (toggles) =>
            toggles.length > 0 && toggles.every((toggle) => (toggle as HTMLInputElement).disabled),
        ),
    )
    .toBe(true)
  await expect
    .poll(() =>
      modalButton(page, 'Save').evaluate((button) => (button as HTMLButtonElement).disabled),
    )
    .toBe(true)
})
