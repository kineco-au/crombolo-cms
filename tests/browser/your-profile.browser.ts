/**
 * Story 870: the picture at the top right opens a menu, *Your profile* is a page with an address,
 * an extension's box and action are on it, and leaving it unsaved asks first. Story 868: a
 * picture is moved and zoomed with the keyboard before it is kept, and shows at the top at once.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const PROFILE = '/crombolo/section/profile'
const picture = (page: Page) => page.locator('crombolo-profile-menu #picture')
const card = (page: Page) => page.locator('crombolo-profile-card')

test('the picture opens a menu with the keyboard, and it opens the page', async ({ page }) => {
  await signIn(page)
  await picture(page).focus()
  await page.keyboard.press('Enter')
  const items = page.getByRole('menuitem')
  await expect(items).toHaveText(['Your profile', 'View as', 'Sign out'])
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(items.last()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(items).toHaveCount(0)
  await expect(picture(page)).toBeFocused()

  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`${PROFILE}$`))
  await expect(page.getByRole('heading', { name: 'Your profile', level: 1 })).toBeVisible()
  await expect(
    page.locator('umb-backoffice-header-sections').getByRole('tab', { name: 'Your profile' }),
  ).toHaveCount(0)
})

test('the menu opens inside a window as narrow as a phone', async ({ page }) => {
  await signIn(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await picture(page).click()
  const menu = await page.getByRole('menu').boundingBox()
  expect(menu?.x).toBeGreaterThanOrEqual(0)
  expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(390)
})

test("an extension's box and action are on the page as they are", async ({ page }) => {
  await signIn(page)
  await page.goto(PROFILE)
  await expect(card(page).locator('uui-box')).toBeVisible()
  await page.locator('umb-backoffice').evaluate((backoffice) => {
    const { extensionRegistry } = backoffice as unknown as {
      extensionRegistry: { register(manifest: object): void }
    }
    customElements.define(
      'acme-badges',
      class extends HTMLElement {
        constructor() {
          super()
          this.attachShadow({ mode: 'open' }).innerHTML = '<p>Three badges</p>'
        }
      },
    )
    extensionRegistry.register({
      type: 'userProfileApp',
      alias: 'Acme.UserProfileApp.Badges',
      name: 'Acme Badges',
      elementName: 'acme-badges',
      meta: { label: 'Badges', pathname: 'badges' },
    })
    extensionRegistry.register({
      type: 'currentUserAction',
      kind: 'default',
      alias: 'Acme.CurrentUser.Badge',
      name: 'Acme Badge',
      api: class {
        async getHref() {}
        async execute() {
          document.title = 'Badge ordered'
        }
        destroy() {}
        hostConnected() {}
        hostDisconnected() {}
      },
      meta: { label: 'Order a badge' },
    })
  })
  await expect(page.getByText('Three badges')).toBeVisible()
  await page.getByRole('button', { name: 'Order a badge' }).click()
  await expect(page).toHaveTitle('Badge ordered')
})

test('leaving with a language chosen and not saved asks first', async ({ page }) => {
  await signIn(page)
  await page.goto(PROFILE)
  const language = card(page).locator('select')
  await language.selectOption('da-dk')
  const inbox = page.locator('umb-backoffice-header-sections').getByRole('tab', { name: 'Inbox' })
  await inbox.click()
  const asks = page.locator('umb-discard-changes-modal')
  await asks.getByRole('button', { name: 'Stay' }).click()
  await expect(page).toHaveURL(new RegExp(`${PROFILE}$`))
  await expect(language).toHaveValue('da-dk')

  await inbox.click()
  await asks.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page).toHaveURL(/\/section\/inbox/)
  await settle(page)
})

test('a handle is told wrong as it is typed, and kept with Save (869)', async ({ page }) => {
  await signIn(page)
  await page.goto(PROFILE)
  const handle = card(page).getByRole('textbox', { name: 'Handle' })
  const save = card(page).getByRole('button', { name: 'Save', exact: true })
  await expect(handle).toHaveValue(/^[a-z]{2,30}$/)
  const before = await handle.inputValue()
  await handle.fill('not letters')
  await expect(card(page).getByText('Use letters only')).toBeVisible()
  await expect(save).toBeDisabled()
  for (const next of ['anotherhandle', before]) {
    await handle.fill(next)
    const kept = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith('/crombolo/api/handle'),
    )
    await save.click()
    expect((await kept).status()).toBe(200)
  }
})

test('a picture is fitted with the keyboard, shows at the top at once, and is removed', async ({
  page,
}) => {
  await signIn(page)
  await page.goto(PROFILE)
  await card(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'me.png',
      mimeType: 'image/png',
      buffer: readFileSync(join(process.cwd(), 'tests/fixtures/pixel.png')),
    })
  const dialog = page.getByRole('dialog', { name: 'Your picture' })
  const picked = dialog.locator('.frame img')
  await expect(picked).toBeVisible()
  await expect(dialog.getByRole('application')).toBeFocused()
  const zoom = dialog.getByRole('slider', { name: 'Zoom' })
  await expect(zoom).toHaveValue('1')
  await page.keyboard.press('+')
  await expect(zoom).not.toHaveValue('1')
  const left = await picked.evaluate((image) => (image as HTMLElement).style.left)
  await page.keyboard.press('ArrowLeft')
  await expect
    .poll(() => picked.evaluate((image) => (image as HTMLElement).style.left))
    .not.toBe(left)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(picture(page).locator('img')).toBeVisible()

  await card(page).getByRole('button', { name: 'Remove picture' }).click()
  await expect(picture(page).locator('img')).toHaveCount(0)
})
