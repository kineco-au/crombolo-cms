/**
 * Story 652: a collection view left within the 100ms its load waits raises no error.
 * The load once ran after the view had withdrawn its repository and threw
 * "Missing repository for [object Object]". Media is the list that withdraws its repository
 * as it is left; Members and Users keep theirs, so they never met it.
 */
import type { Locator, Page } from '@playwright/test'
import { goToSection, settle, signIn, test } from './fixtures.ts'

const strip = (page: Page) => page.locator('crombolo-content-strip')

/** Opens a list and leaves it before it has loaded. */
async function leaveEarly(page: Page, open: Locator, away: Locator) {
  // When the list's load starts depends on the machine, so leave after each wait in turn.
  for (let wait = 20; wait <= 400; wait += 20) {
    await open.evaluate((link: HTMLElement) => link.click())
    await page.waitForTimeout(wait)
    await away.evaluate((link: HTMLElement) => link.click())
    await page.waitForTimeout(250)
  }
  await settle(page)
}

test('Media left before its list loads raises no error', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'Context request was cancelled')
  await signIn(page)
  await goToSection(page, 'Content')
  await settle(page)
  await leaveEarly(
    page,
    strip(page).getByRole('link', { name: 'Media' }),
    strip(page).getByRole('link', { name: 'Content' }),
  )
})
