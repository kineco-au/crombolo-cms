import { expect, type Page } from '@playwright/test'

/** The back office starts below the banners and ends with the window, so that its last row is seen (story 1346). */
export async function endsWithTheWindow(page: Page, below: number) {
  await expect
    .poll(() =>
      page.locator('umb-app').evaluate((app) => {
        const { top, bottom } = app.getBoundingClientRect()
        return [Math.round(top), Math.round(bottom) - window.innerHeight]
      }),
    )
    .toEqual([below, 0])
}
