/**
 * Story 733: on a workspace's site a tester registers through a wrapped action, signs in as the
 * member they made, asks for a reset, sees the e-mail that was not sent, follows its link in a
 * tab of its own and signs in with the new password. Another browser sees none of it.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

/** The site's reset page (serve.ts), which the e-mail's link opens; every home page has the forms. */
const path = '/tester-account'

const JOIN = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export const join = interceptable(async (form, { site }) => {
  const made = await site().members.register({
    email: String(form.get('email')),
    name: 'Ada',
    password: String(form.get('secret')),
  })
  return made.isOk() ? ok(made.value) : made
})
`

test('a tester registers, signs in and resets a password as a member nobody else sees', async ({
  page,
  browser,
  diagnostics,
}) => {
  // Playwright's own scripts, refused by the sandbox the e-mail is shown in.
  diagnostics.allowed.push(
    `Blocked script execution in 'http://localhost:${process.env.CROMBOLO_BROWSER_PORT ?? 3210}/crombolo/scratch/emails/`,
  )
  await signIn(page)
  const suffix = Math.random().toString(36).slice(2, 7)
  const ada = `ada-${suffix}@example.test`
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Your account' }],
      variants: [{ culture: null, segment: null, name: 'Tester account' }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)

  const made = await page.request.post(WORKSPACES, { data: { name: `Journey ${suffix}` } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const withForms = `import { ForgotPasswordForm, ResetPasswordForm, SignInForm, usePage } from '@crombolo/crombolo'
import * as members from '../actions/members.ts'

function Account() {
  const page = usePage()
  const token = new URL(page.request.url).searchParams.get('token')
  return <section>
    <p id="who">{page.member ? page.member.name : 'nobody'}</p>
    <form action={members.join}><label>Join as <input name="email" /></label><label>Choose a password <input name="secret" type="password" /></label><button>Join</button></form>
    <SignInForm returnUrl="${path}" />
    <ForgotPasswordForm returnUrl="${path}" />
    {token ? <ResetPasswordForm token={token} returnUrl="${path}" /> : null}
  </section>
}
${template.content.replace('<main>', '<main><Account />')}`
  const action = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: { name: 'members.ts', parent: { path: '/actions' }, content: JOIN },
  })
  expect(action.status(), await action.text()).toBe(201)
  const saved = await page.request.put(partial('/content-types/homePage.tsx'), {
    headers: inside,
    data: { content: withForms },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  const card = page.getByRole('dialog', { name: 'Intercepted, not performed' })
  await page.getByLabel('Join as').fill(ada)
  await page.getByLabel('Choose a password').fill('a-long-password-1')
  await page.getByRole('button', { name: 'Join' }).click()
  await expect(card.getByText('Register a member')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('#who')).toHaveText('nobody')
  await card.getByRole('button', { name: 'Close' }).click()

  await page.getByLabel('Username').fill(ada)
  await page.getByLabel('Password', { exact: true }).fill('a-long-password-1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('#who')).toHaveText('Ada', { timeout: 20_000 })

  await page.getByLabel('E-mail address').fill(ada)
  await page.getByRole('button', { name: 'Send me a link' }).click()
  await expect(card.getByText('Send an email')).toBeVisible({ timeout: 20_000 })
  const before = page.url()
  await card.getByRole('button', { name: 'See the email' }).click()
  const panel = page.getByRole('complementary', { name: 'The email' })
  await expect(panel.getByRole('heading', { name: 'Intercepted email' })).toBeVisible()
  await expect(panel.getByText(ada, { exact: true })).toBeVisible()
  const link = page.frameLocator('aside iframe').getByRole('link')
  await expect(link).toBeVisible()
  // Nothing of ours is among them: the e-mail as it is served carries no script.
  const shown = await panel.locator('iframe').getAttribute('src')
  const email = await page.request.get(shown ?? '')
  expect(email.status()).toBe(200)
  expect(await email.text()).not.toContain('<script')

  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await tab.getByLabel('New password').fill('another-password-2')
  await tab.getByRole('button', { name: 'Set my password' }).click()
  // Every session begun with the old password is over.
  await expect(tab.locator('#who')).toHaveText('nobody', { timeout: 20_000 })
  await tab.getByLabel('Username').fill(ada)
  await tab.getByLabel('Password', { exact: true }).fill('another-password-2')
  await tab.getByRole('button', { name: 'Sign in' }).click()
  await expect(tab.locator('#who')).toHaveText('Ada', { timeout: 20_000 })
  await tab.close()

  // Closing the panel leaves the page as it was.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toBeHidden()
  expect(page.url()).toBe(before)

  // Another browser on the same workspace's site is not signed in, and cannot sign in as them.
  const context = await browser.newContext()
  const other = await context.newPage()
  await signIn(other)
  const theirs = await other.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  await other.goto(((await theirs.json()) as { url: string }).url)
  await expect(other.locator('#who')).toHaveText('nobody', { timeout: 20_000 })
  await other.getByLabel('Username').fill(ada)
  await other.getByLabel('Password', { exact: true }).fill('another-password-2')
  await other.getByRole('button', { name: 'Sign in' }).click()
  await expect(other.getByRole('alert')).toBeVisible({ timeout: 20_000 })
  await expect(other.locator('#who')).toHaveText('nobody')
  await context.close()
})
