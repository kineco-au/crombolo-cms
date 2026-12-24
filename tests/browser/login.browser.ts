/**
 * Story 026's login flows on our login page: an invited user follows their link,
 * chooses a password and signs in; later they forget it, ask for a reset link
 * from the sign-in screen, and choose a new one. The browser site records the
 * links it would have e-mailed.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const WRITERS = '9fc2a16f-528c-46d6-a014-75bf4ec2480c'
const LINKS = join(import.meta.dirname, '../../output/browser-links.jsonl')

function lastLink(email: string, kind: 'invite' | 'reset'): string | undefined {
  return readFileSync(LINKS, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { email: string; kind: string; link: string })
    .filter((entry) => entry.email === email && entry.kind === kind)
    .at(-1)?.link
}

async function choosePassword(page: Page, heading: string, password: string) {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  await page.locator('input[name="password"]').fill(password)
  await page.locator('input[name="confirm"]').fill(password)
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByText('Your password is set. Sign in with it now.')).toBeVisible()
}

async function signInAs(page: Page, email: string, password: string) {
  await page.locator('input[name="username"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })
  await settle(page)
}

/** Whether every field and button of the sign-in page can be reached, clear of the pastry. */
async function expectClear(page: Page) {
  for (const control of [
    page.locator('input[name="username"]'),
    page.locator('input[name="password"]'),
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ]) {
    await control.scrollIntoViewIfNeeded()
    await expect(control).toBeInViewport({ ratio: 0.99 })
    await control.click({ trial: true })
  }
  const covered = await page.locator('crombolo-login').evaluate((login) => {
    const root = login.shadowRoot as ShadowRoot
    const picture = root.querySelector('.pastry div') as HTMLElement
    if (getComputedStyle(picture).display === 'none') return []
    const sun = picture.getBoundingClientRect()
    const [x, y] = [sun.left + sun.width / 2, sun.top + sun.height / 2]
    return Array.from(root.querySelectorAll('uui-input, uui-button'))
      .filter((control) => {
        const box = control.getBoundingClientRect()
        const dx = Math.max(box.left - x, 0, x - box.right)
        const dy = Math.max(box.top - y, 0, y - box.bottom)
        return Math.hypot(dx, dy) < sun.width / 2
      })
      .map((control) => control.getAttribute('label'))
  })
  expect(covered).toEqual([])
}

test('the sign-in page can be used at any size, and the pastry covers nothing', async ({
  page,
}) => {
  await page.goto('/crombolo/login')
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 420],
    [720, 450],
    [667, 320],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expectClear(page)
  }
})

test('the sign-in page works without its picture', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('login-pastry')
  await page.route('**/graphics/login-pastry', (route) => route.abort())
  await page.goto('/crombolo/login')
  await expect(page.locator('crombolo-login')).toHaveCSS('background-color', 'rgb(40, 18, 10)')
  await expectClear(page)
})

test('a refusal marks the password, and High contrast has no picture', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('401')
  await page.goto('/crombolo/login')
  const login = page.locator('crombolo-login')
  await expect(login.locator('.pastry')).toHaveCount(1)
  await expect(page.locator('input[name="username"]')).toHaveAttribute('autocomplete', 'username')
  await expect(page.locator('input[name="password"]')).toHaveAttribute(
    'autocomplete',
    'current-password',
  )
  await page.locator('input[name="username"]').fill('nobody@example.com')
  await page.locator('input[name="password"]').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(login.getByRole('alert')).toHaveText('Those credentials were not recognised.')
  await expect(login.locator('uui-input#password')).toHaveClass('mistyped')

  await page.evaluate(() => localStorage.setItem('umb-theme-alias', 'umb-high-contrast-theme'))
  await page.reload()
  await expect(page.locator('input[name="username"]')).toBeVisible()
  await expect(login.locator('.pastry')).toHaveCount(0)
  await expect(login).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

test('an invited user sets a password from their link; a forgotten one is reset from the sign-in screen', async ({
  page,
  browser,
  diagnostics,
}) => {
  // Three cold backoffice boots — the admin's, the invited user's, and the same
  // user's again after the reset — each in a context of its own, so each links
  // the whole module graph against an empty cache. That costs ~12s a boot on a
  // runner, and the run that exposed this reached the last step at 60.8s against
  // the 60s default: nothing hung, the budget was simply one test's worth for
  // three tests' work. Raising the default instead would blunt the signal for
  // the single-boot tests, which sit comfortably inside it.
  test.slow()
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  await signIn(page)
  const invite = await page.request.post(`${API}/user/invite`, {
    data: {
      email,
      userName: email,
      name: 'Invited',
      userGroupIds: [{ id: WRITERS }],
      message: null,
    },
  })
  expect(invite.status()).toBe(201)
  await expect.poll(() => lastLink(email, 'invite')).toBeDefined()

  // The invitation, in a browser with no session
  const context = await browser.newContext()
  const guest = await context.newPage()
  diagnostics.attach(guest)
  await guest.goto(lastLink(email, 'invite') as string)
  await choosePassword(guest, 'Choose your password', 'the-first-password')
  await guest.goto('/crombolo')
  await signInAs(guest, email, 'the-first-password')
  await context.close()

  // Forgotten: the sign-in screen sends a reset link
  const later = await browser.newContext()
  const forgetful = await later.newPage()
  diagnostics.attach(forgetful)
  await forgetful.goto('/crombolo')
  await forgetful.getByRole('button', { name: 'Forgotten password?' }).click()
  await forgetful.locator('input[name="email"]').fill(email)
  await forgetful.getByRole('button', { name: 'Send reset link' }).click()
  await expect(forgetful.getByText('If that address belongs to an account')).toBeVisible()
  await expect.poll(() => lastLink(email, 'reset')).toBeDefined()
  await forgetful.goto(lastLink(email, 'reset') as string)
  await choosePassword(forgetful, 'Choose a new password', 'the-second-password')
  await forgetful.goto('/crombolo')
  await signInAs(forgetful, email, 'the-second-password')
  await later.close()
})
