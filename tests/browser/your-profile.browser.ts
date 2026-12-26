/**
 * Story 870: the picture at the top right opens a menu, *Your profile* is a page with an address,
 * an extension's box and action are on it, and leaving it unsaved asks first.
 */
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
          this.attachShadow({ mode: 'open' }).textContent = 'Three badges'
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
