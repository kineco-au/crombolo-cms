/** Story 858: a host's notice offers its link as a button, held by the question on unsaved changes. */
import { expect, settle, signIn, test } from './fixtures.ts'

test("a notice's link is a button to follow, and it stays until it is closed", async ({ page }) => {
  const notice = { link: null, headline: null, linkLabel: null, createdAt: '2026-12-26T10:00:00Z' }
  let waiting: object[] = []
  await page.route('**/crombolo/api/notices/mine', (route) => {
    const items = waiting
    waiting = []
    return route.fulfill({ json: { items } })
  })
  await signIn(page)
  waiting = [
    {
      ...notice,
      kind: 'failure',
      message: 'Remove the headline first.',
      link: '/crombolo/section/settings',
      linkLabel: 'Go to Publishing',
    },
    {
      ...notice,
      kind: 'info',
      headline: 'Waiting for someone to publish it',
      message: '<b>Two</b> pages are ready.',
      link: '/crombolo/section/content',
    },
    { ...notice, kind: 'info', message: 'The live site is copied tonight.' },
  ]
  await page.goto('/crombolo/section/content')
  const notices = page.locator('crombolo-notice')
  await expect(notices).toHaveCount(3, { timeout: 30_000 })
  await expect(notices.nth(0)).toContainText('Not live yet')
  await expect(notices.nth(0)).not.toContainText('/crombolo')
  await expect(notices.nth(1)).toContainText('<b>Two</b> pages are ready.')
  await expect(notices.nth(1).getByRole('button', { name: 'Open' })).toBeVisible()
  await expect(notices, 'the one with no link goes').toHaveCount(2, { timeout: 15_000 })
  await settle(page)

  await page.evaluate(() => Object.assign(window, { sameDocument: true }))
  await page.getByRole('button', { name: 'Go to Publishing' }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/crombolo\/section\/settings/)
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true)
  await expect(notices).toHaveCount(2)
})
