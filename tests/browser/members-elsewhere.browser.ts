/**
 * Story 444 in the real back office: on a site whose members the suite's server holds,
 * the Members section says where they are kept, lists them, and saves a change there; a
 * member group renamed from it warns how many pages' rules name the group first.
 *
 * Story 461: with that site not answering, the Members and Member groups lists and a
 * member's editor say so with Try again in their place, and come back once it answers.
 *
 * Story 830: the site's own code saying it needs attention shows as a badge after its name.
 */
import type { APIRequestContext, Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  CONTENT_SITE_URL,
  expect,
  MEMBERS_CONTENT_SITE,
  MEMBERS_SOURCE_SWITCH,
  MEMBERS_SOURCE_URL,
  SITE_ATTENTION,
  settle,
  signIn,
  test,
  treeRow,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const unique = (name: string) => `${name}-${Math.random().toString(36).slice(2, 7)}`

/** The content site's service account on the suite's server, made once. */
async function contentSiteAccount(page: Page): Promise<void> {
  const token = await page.request.post(`${API}/security/back-office/token`, {
    form: {
      grant_type: 'client_credentials',
      client_id: MEMBERS_CONTENT_SITE.id,
      client_secret: MEMBERS_CONTENT_SITE.secret,
    },
  })
  if (token.ok()) return
  const groups = await (await page.request.get(`${API}/user-group?skip=0&take=100`)).json()
  const admin = groups.items.find((g: { alias: string }) => g.alias === 'admin')
  const made = await page.request.post(`${API}/user`, {
    data: {
      kind: 'Api',
      email: 'content-site@example.test',
      userName: 'content-site@example.test',
      name: 'Content site',
      userGroupIds: [{ id: admin.id }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const credential = await page.request.post(`${API}/user/${key}/client-credentials`, {
    data: { clientId: MEMBERS_CONTENT_SITE.id, clientSecret: MEMBERS_CONTENT_SITE.secret },
  })
  expect(credential.status()).toBe(200)
}

async function createMember(request: APIRequestContext, name: string) {
  const types = await (await request.get(`${API}/tree/member-type/root?skip=0&take=10`)).json()
  const response = await request.post(`${API}/member`, {
    data: {
      memberType: { id: types.items[0].id },
      email: `${name}@example.test`,
      username: name,
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(response.status(), await response.text()).toBe(201)
  return response.headers()['umb-generated-resource'] as string
}

/**
 * A Management API call to the content site from its own page, in a workspace where one is named. Its sign-in cookies are
 * Secure, which Chromium keeps for http://127.0.0.1 and Playwright's request API does not send.
 */
async function onContentSite(
  page: Page,
  method: string,
  path: string,
  data?: unknown,
  workspace?: string,
) {
  return page.evaluate(
    async ({ method, url, data, workspace }) => {
      const response = await fetch(url, {
        method,
        headers: {
          ...(data === undefined ? {} : { 'content-type': 'application/json' }),
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      })
      return {
        status: response.status,
        made: response.headers.get('umb-generated-resource'),
        text: await response.text(),
      }
    },
    {
      method,
      url: `${CONTENT_SITE_URL}${path.startsWith(WORKSPACES) ? '' : API}${path}`,
      data,
      workspace,
    },
  )
}

/** Signed in to the content site, whose cookies are its own. */
async function signInToContentSite(page: Page) {
  await page.goto(`${CONTENT_SITE_URL}/crombolo`)
  await page.locator('input[name="username"]').fill(BROWSER_ADMIN.login)
  await page.locator('input[name="password"]').fill(BROWSER_ADMIN.password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })
  await settle(page)
}

test('the Members section lists and changes the members another site holds', async ({ page }) => {
  await signIn(page)
  await contentSiteAccount(page)
  const name = unique('held')
  const key = await createMember(page.request, name)

  await signInToContentSite(page)
  await page.goto(`${CONTENT_SITE_URL}/crombolo/section/member-management`)
  await settle(page)
  await expect(page.locator('[data-mark="members-source"]')).toContainText(
    'Members are kept at http://localhost:',
  )
  await page
    .locator('umb-section-sidebar')
    .getByRole('link', { name: 'Members', exact: true })
    .click()
  await expect(page.locator('crombolo-member-table').getByRole('link', { name })).toBeVisible()

  await page.goto(
    `${CONTENT_SITE_URL}/crombolo/section/member-management/workspace/member/edit/${key}`,
  )
  await settle(page)
  await page.getByRole('textbox', { name: 'Enter a name...' }).fill(`${name} renamed`)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await settle(page)
  await expect
    .poll(async () => {
      const there = await (await page.request.get(`${API}/member/${key}`)).json()
      return there.variants[0].name
    })
    .toBe(`${name} renamed`)
})

test('renaming a member group renames it there, and the pages here that name it follow (850)', async ({
  page,
}) => {
  await signIn(page)
  await contentSiteAccount(page)
  const groupName = unique('Gold')
  const made = await page.request.post(`${API}/member-group`, { data: { name: groupName } })
  expect(made.status()).toBe(201)
  const group = made.headers()['umb-generated-resource'] as string

  await signInToContentSite(page)
  const types = JSON.parse(
    (await onContentSite(page, 'GET', '/document-type/allowed-at-root?skip=0&take=10')).text,
  )
  const opened = await onContentSite(page, 'POST', WORKSPACES, { name: 'Set up' })
  expect(opened.status, opened.text).toBe(201)
  const { key: workspace } = JSON.parse(opened.text) as { key: string }
  const created = await onContentSite(
    page,
    'POST',
    '/document',
    {
      documentType: { id: types.items[0].id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Members only' }],
      variants: [{ culture: null, segment: null, name: unique('Members only') }],
    },
    workspace,
  )
  expect(created.status, created.text).toBe(201)
  const pageKey = created.made as string
  const rule = await onContentSite(
    page,
    'POST',
    `/document/${pageKey}/public-access`,
    {
      memberUserNames: [],
      memberGroupNames: [groupName],
      loginDocument: { id: pageKey },
      errorDocument: { id: pageKey },
    },
    workspace,
  )
  expect(rule.status, rule.text).toBe(201)
  const live = await onContentSite(page, 'POST', `${WORKSPACES}/${workspace}/publish`, {
    accept: [],
  })
  expect(live.status, live.text).toBe(200)

  await page.goto(
    `${CONTENT_SITE_URL}/crombolo/section/member-management/workspace/member-group/edit/${group}`,
  )
  await settle(page)
  await page.locator('umb-workspace-header-name-editable uui-input input').fill(`${groupName} plus`)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await settle(page)
  await expect
    .poll(async () => (await (await page.request.get(`${API}/member-group/${group}`)).json()).name)
    .toBe(`${groupName} plus`)
  const rewritten = JSON.parse(
    (await onContentSite(page, 'GET', `/document/${pageKey}/public-access`)).text,
  )
  expect(rewritten.groups.map((g: { name: string }) => g.name)).toEqual([`${groupName} plus`])
})

/** Makes the address the content site reaches its members at fail, or answer again. */
async function membersSourceIs(request: APIRequestContext, state: 'down' | 'up') {
  const switched = await request.post(`${MEMBERS_SOURCE_URL}${MEMBERS_SOURCE_SWITCH}`, {
    data: state,
    headers: { 'content-type': 'text/plain' },
  })
  expect(switched.status()).toBe(204)
}

test('with the live site down, its Members section gives way to a page that says so, and comes back', async ({
  page,
  diagnostics,
}) => {
  await signIn(page)
  await contentSiteAccount(page)
  const name = unique('away')
  const key = await createMember(page.request, name)
  await signInToContentSite(page)
  const editor = `${CONTENT_SITE_URL}/crombolo/section/member-management/workspace/member/edit/${key}`
  // Story 545: one page stands in for the live side's sections while it does not answer.
  const away = page.locator('[data-mark="live-site-away"]')

  // What the section asked for while it was down fails, as it should.
  diagnostics.allowed.push("isn't answering", 'status of 503 (Service Unavailable)')
  await membersSourceIs(page.request, 'down')
  try {
    await page.goto(editor)
    await expect(away).toContainText("Live site isn't answering", { timeout: 30_000 })
    await expect(page.getByRole('textbox', { name: 'Enter a name...' })).toHaveCount(0)
    await expect(page.locator('crombolo-member-table')).toHaveCount(0)

    // Try again while it is still down: still down, said the same.
    await away.getByRole('button', { name: 'Try again' }).click()
    await expect(away).toContainText("Live site isn't answering")
  } finally {
    await membersSourceIs(page.request, 'up')
  }

  await away.getByRole('button', { name: 'Try again' }).click()
  await expect(away).toHaveCount(0, { timeout: 30_000 })
  await expect(page.getByRole('textbox', { name: 'Enter a name...' })).toHaveValue(name, {
    timeout: 30_000,
  })
})

test('member types stay in Settings, as the members are another site’s (633)', async ({ page }) => {
  await signInToContentSite(page)
  await page.goto(`${CONTENT_SITE_URL}/crombolo/section/settings`)
  await page.locator('crombolo-settings-landing').getByText('Member types').first().click()
  await expect(page).toHaveURL(/\/section\/settings\/dashboard\/member-types/)
  const row = page.locator(`crombolo-definition-type-tree ${treeRow('Member types')}`)
  await row.getByText('Built in', { exact: true }).click()
  await row.locator('uui-menu-item[label="Member"]').getByText('Member', { exact: true }).click()
  const editor = /\/crombolo\/section\/settings\/workspace\/member-type\/edit\/([0-9a-f-]+)/
  await expect(page).toHaveURL(editor)
  await expect(page.locator('umb-member-type-workspace-editor')).toBeVisible()
  const key = editor.exec(page.url())?.[1]
  // A link to it in Members opens it here, not on the live side.
  await page.goto(
    `${CONTENT_SITE_URL}/crombolo/section/member-management/workspace/member-type/edit/${key}`,
  )
  await expect(page).toHaveURL(editor, { timeout: 30_000 })
  await expect(page.locator('umb-member-type-workspace-editor')).toBeVisible()
})

test('a badge after this site’s name says it needs attention, and opens the place given (830)', async ({
  page,
}) => {
  await signInToContentSite(page)
  await page.goto(`${CONTENT_SITE_URL}/crombolo/section/content`)
  const sites = page.getByRole('navigation', { name: 'Sites' })
  const here = sites.getByRole('group', { name: `This site: ${SITE_ATTENTION.label}` })
  await expect(here).toBeVisible({ timeout: 30_000 })
  await expect(here.getByRole('link', { name: 'This site' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const badge = here.getByRole('link', { name: SITE_ATTENTION.label })
  await expect(badge).toHaveAttribute('href', `/crombolo/${SITE_ATTENTION.href}`)
  await badge.click()
  await expect(page).toHaveURL(/\/crombolo\/section\/settings/)
  await expect(
    sites.getByRole('group', { name: `This site: ${SITE_ATTENTION.label}` }),
  ).toBeVisible()
})
