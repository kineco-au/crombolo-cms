/**
 * Nothing a person sees names Umbraco: not the dialog a timed-out session
 * shows, and not any section of the backoffice. Text, image alternatives and
 * labels are read through every shadow root, which is where the client keeps
 * almost everything. And each way of signing in again from that dialog (story 809).
 */

import type { Page } from '@playwright/test'
import { base32Decode, totpCode, totpStep } from '../../packages/auth/src/totp.ts'
import {
  BROWSER_ADMIN,
  expect,
  goToSection,
  settle,
  signIn,
  test,
  workInWorkspace,
} from './fixtures.ts'

/** Every piece of text a person can read or a screen reader announces. */
async function displayed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [document.title]
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement?.tagName
        if (parent !== 'STYLE' && parent !== 'SCRIPT' && parent !== 'NOSCRIPT')
          out.push(node.textContent ?? '')
        return
      }
      if (node instanceof Element) {
        for (const name of ['alt', 'title', 'aria-label', 'label', 'placeholder', 'headline'])
          out.push(node.getAttribute(name) ?? '')
        if (node.shadowRoot) walk(node.shadowRoot)
      }
      for (const child of Array.from(node.childNodes)) walk(child)
    }
    walk(document.body)
    return out.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean)
  })
}

const naming = (texts: string[]) => [...new Set(texts.filter((text) => /umbraco/i.test(text)))]

/** Ends the session as a timeout does, through the auth context the client uses. */
async function timeOut(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const find = (root: Document | ShadowRoot, tag: string): Element | null => {
      const hit = root.querySelector(tag)
      if (hit) return hit
      for (const element of Array.from(root.querySelectorAll('*'))) {
        const inner = element.shadowRoot && find(element.shadowRoot, tag)
        if (inner) return inner
      }
      return null
    }
    const { UmbContextConsumer } = await import('@umbraco-cms/backoffice/context-api')
    const { UMB_AUTH_CONTEXT } = await import('@umbraco-cms/backoffice/auth')
    const host = find(document, 'umb-backoffice-header') as HTMLElement
    new UmbContextConsumer(host, UMB_AUTH_CONTEXT, (auth) => auth?.timeOut()).hostConnected()
  })
}

test('a screen that finds the session over asks for sign-in, and shows no error', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    '401',
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
  )
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  await page.context().clearCookies()
  await page.locator('crombolo-content-strip').getByRole('link', { name: 'Components' }).click()

  const dialog = page.locator('crombolo-sign-in-dialog')
  await expect(dialog.getByText('Your session has ended')).toBeVisible()
  await expect(page.getByText('responded 401')).toHaveCount(0)
})

test('a timed-out session gets crombolo’s dialog, which names no other product', async ({
  page,
}) => {
  await signIn(page)
  await timeOut(page)

  const dialog = page.locator('crombolo-sign-in-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Your session has ended')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.locator('umb-app-auth-modal')).toHaveCount(0)
  await expect(dialog.locator('#logo')).toHaveAttribute('src', /login-logo-alternative-dark$/)
  await expect(dialog.locator('.circles')).toHaveCount(0)
  // The page the person was on stays in view behind it.
  await expect(page.locator('umb-persistent-modal-dialog dialog')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  )
  expect(naming(await displayed(page))).toEqual([])
})

test('in high contrast the dialog has the ordinary logo', async ({ page }) => {
  await signIn(page)
  await page.evaluate(() => localStorage.setItem('umb-theme-alias', 'umb-high-contrast-theme'))
  await page.reload()
  await settle(page)
  await timeOut(page)
  const dialog = page.locator('crombolo-sign-in-dialog')
  await expect(dialog.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(dialog.locator('#logo')).toHaveAttribute('src', /login-logo-alternative$/)
})

const API = '/umbraco/management/api/v1'

/** A page open with a name typed and not saved, its session then ended. */
async function endedWithUnsaved(page: Page, typed: string) {
  await workInWorkspace(page)
  await goToSection(page, 'Content')
  const id = await page.evaluate(async (api) => {
    const roots = await (await fetch(`${api}/tree/document/root?skip=0&take=1`)).json()
    return roots.items[0].id
  }, API)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${id}`)
  const name = page.locator('umb-workspace-split-view-variant-selector input, #name-input input')
  await expect(name.first()).toBeVisible({ timeout: 30_000 })
  await settle(page)
  await name.first().fill(typed)
  await page.context().clearCookies()
  await timeOut(page)
  await expect(page.locator('crombolo-sign-in-dialog')).toBeVisible()
  return name.first()
}

test('the password in the dialog carries on where they were, with no pop-up', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('401')
  const popUps: Page[] = []
  page.on('popup', (popUp) => popUps.push(popUp))
  await signIn(page)
  const name = await endedWithUnsaved(page, 'Not saved yet')
  const dialog = page.locator('crombolo-sign-in-dialog')
  await expect(dialog.getByText(`Password for ${BROWSER_ADMIN.login}`)).toBeVisible()
  const password = dialog.locator('input[name="password"]')
  await expect(password).toBeFocused()

  await password.fill('not the password')
  await password.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText('Those credentials were not recognised.')
  await expect(password).toHaveValue('')
  await expect(password).toBeFocused()

  await password.fill(BROWSER_ADMIN.password)
  await password.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('Not saved yet')
  await expect(name).toBeFocused()
  expect(popUps).toEqual([])
})

test('someone else signs in from the sign-in page, asked first when something is unsaved', async ({
  page,
}) => {
  const native: string[] = []
  page.on('dialog', (asked) => {
    native.push(asked.type())
    asked.accept()
  })
  await signIn(page)
  await endedWithUnsaved(page, 'About to be lost')
  const dialog = page.locator('crombolo-sign-in-dialog')
  await dialog.getByRole('button', { name: 'Not you?' }).click()
  await expect(dialog.getByText('Your unsaved changes on this page will be lost.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog.locator('input[name="password"]')).toBeFocused()
  await dialog.getByRole('button', { name: 'Not you?' }).click()
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/crombolo\/login\?/)
  expect(native).toEqual([])
})

test('two-factor is asked for in the dialog, and a wrong code can be tried again', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('400', '401', '402')
  const person = {
    login: `two-factor-${Date.now()}@example.com`,
    password: 'a-long-enough-password',
  }
  await signIn(page)
  await page.evaluate(
    async ([api, { login, password }]) => {
      const send = (path: string, body: unknown) =>
        fetch(`${api}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      const groups = await (await fetch(`${api}/user-group?skip=0&take=100`)).json()
      const admin = groups.items.find((group: { alias: string }) => group.alias === 'admin')
      const made = await send('/user', {
        kind: 'Default',
        email: login,
        userName: login,
        name: login,
        userGroupIds: [{ id: admin.id }],
      })
      const key = made.headers.get('umb-generated-resource')
      await send(`/user/${key}/change-password`, { newPassword: password })
    },
    [API, person] as const,
  )
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin })
  const theirs = await context.newPage()
  await signIn(theirs, person)
  const authenticator = `${API}/user/current/2fa/UmbracoUserAppAuthenticator`
  const { secret } = (await (await context.request.get(authenticator)).json()) as { secret: string }
  const code = (offset: number) => totpCode(base32Decode(secret), totpStep() + offset)
  const on = await context.request.post(authenticator, { data: { code: await code(-1), secret } })
  expect(on.status()).toBe(200)

  await context.clearCookies()
  await timeOut(theirs)
  const dialog = theirs.locator('crombolo-sign-in-dialog')
  await dialog.locator('input[name="password"]').fill(person.password)
  await dialog.locator('input[name="password"]').press('Enter')
  const field = dialog.locator('input[name="code"]')
  await expect(field).toBeFocused()
  await field.fill('000000')
  await field.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText('That code is not right. Try the next one.')
  await field.fill(await code(0))
  await field.press('Enter')
  await expect(dialog).toHaveCount(0)
  await context.close()
})

test('someone who signed in with a provider gets its button, and its pop-up closes the dialog', async ({
  page,
}) => {
  // The suite has no provider: the server's answer is given here, and the pop-up signs in by the page.
  await page
    .context()
    .route('**/security/back-office/signed-in-with', (route) =>
      route.fulfill({ json: { password: false, provider: { id: 'fake', name: 'Microsoft' } } }),
    )
  await page.context().route('**/security/back-office/external-login?*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script>location.replace("/crombolo/login?ReturnUrl=/crombolo/auth-callback")</script>',
    }),
  )
  await signIn(page)
  const name = await endedWithUnsaved(page, 'Kept through a pop-up')
  const dialog = page.locator('crombolo-sign-in-dialog')
  await expect(dialog.locator('input')).toHaveCount(0)
  const opened = page.waitForEvent('popup')
  await dialog.getByRole('button', { name: 'Sign in with Microsoft' }).click()
  const popUp = await opened
  await popUp.locator('input[name="username"]').fill(BROWSER_ADMIN.login)
  await popUp.locator('input[name="password"]').fill(BROWSER_ADMIN.password)
  await popUp.locator('input[name="password"]').press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(name).toHaveValue('Kept through a pop-up')
})

test('no section of the backoffice names Umbraco', async ({ page, diagnostics }) => {
  // Leaving each section as soon as it renders is the client's known race (see
  // `settle`); this test reads text, so the race's errors are not its concern.
  diagnostics.allowed.push(
    'Tree context is not set',
    'provideAt is not a function',
    'repository is missing',
  )
  await signIn(page)
  const found: string[] = []
  for (const section of [
    'Site',
    'Media',
    'Library',
    'Settings',
    'Users',
    'Members',
    'Translation',
    'Forms',
  ]) {
    // Not `goToSection`: Settings opens on its landing page, with no sidebar.
    if (section === 'Settings')
      await page
        .locator('umb-backoffice-header-apps')
        .getByRole('link', { name: 'Settings' })
        .click()
    // Forms, Media, Library and Translation have no tab: they are places under Content
    // (stories 289, 385, 419).
    // Users are in Settings (story 429).
    else if (section === 'Users')
      await page.goto('/crombolo/section/settings/users/workspace/user-root')
    else if (section === 'Forms') await page.goto('/crombolo/section/content/forms')
    else if (section === 'Media') await page.goto('/crombolo/section/content/media')
    else if (section === 'Library') await page.goto('/crombolo/section/content/library')
    else if (section === 'Translation') await page.goto('/crombolo/section/content/translation')
    else {
      await page
        .locator('umb-backoffice-header-sections')
        .getByRole('tab', { name: section })
        .click()
      await expect(page.locator('umb-backoffice-header-sections uui-tab[active]')).toHaveAttribute(
        'label',
        section,
      )
    }
    await page.waitForLoadState('networkidle')
    // Section content draws after its manifests resolve, a beat after the tab:
    // read once it has grown past the header's own text and stopped changing.
    let last = -1
    await expect
      .poll(
        async () => {
          const count = (await displayed(page)).length
          const settled = count === last && count > 50
          last = count
          return settled
        },
        { timeout: 20_000, intervals: [500] },
      )
      .toBe(true)
    for (const text of naming(await displayed(page))) found.push(`${section}: ${text}`)
  }
  expect(found).toEqual([])
})
