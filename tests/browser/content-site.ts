/**
 * Story 444: the second site `serve.ts` boots, whose members the suite's server holds: its
 * account there, signing in to it, and calls to its Management API.
 */
import type { Page } from '@playwright/test'
import {
  BROWSER_ADMIN,
  CONTENT_SITE_URL,
  expect,
  MEMBERS_CONTENT_SITE,
  settle,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'
export const WORKSPACES = '/crombolo/crombolo/api/workspaces'

/** The content site's service account on the suite's server, made once. */
export async function contentSiteAccount(page: Page): Promise<void> {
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

/**
 * A Management API call to the content site from its own page, in a workspace where one is named. Its sign-in cookies are
 * Secure, which Chromium keeps for http://127.0.0.1 and Playwright's request API does not send.
 */
export async function onContentSite(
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
export async function signInToContentSite(page: Page) {
  await page.goto(`${CONTENT_SITE_URL}/crombolo`)
  await page.locator('input[name="username"]').fill(BROWSER_ADMIN.login)
  await page.locator('input[name="password"]').fill(BROWSER_ADMIN.password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })
  await settle(page)
}
