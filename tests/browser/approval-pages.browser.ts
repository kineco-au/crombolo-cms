/**
 * Story 810: the pages a command-line sign-in, an agent and a push are approved on, with the
 * sign-in page's look: what is asked and its buttons reached at any size, and no circles
 * in High contrast or forced colours.
 */
import type { Page } from '@playwright/test'
import { API, Lookups } from './accessibility-screens.ts'
import { expect, signIn, test } from './fixtures.ts'

const JOB = '/crombolo/remote/v1/jobs/a-push'

async function askingDevice(page: Page): Promise<string> {
  const response = await page.request.post(`${API}/security/back-office/device`, {
    form: { client_id: 'crombolo-cli' },
  })
  expect(response.ok()).toBe(true)
  const { user_code } = (await response.json()) as { user_code: string }
  return `/crombolo/device?user_code=${user_code}`
}

/** A push that waits, answered here: the suite's own site takes none that need approving. */
async function askingPush(page: Page): Promise<string> {
  await page.route(`**${JOB}`, (route) =>
    route.fulfill({
      json: {
        state: 'approval-required',
        requestedBy: 'Maya Lind',
        environment: 'production',
        createdAt: '2026-12-24T10:12:00.000Z',
      },
    }),
  )
  return '/crombolo/remote-approval?job=a-push'
}

const PAGES = [
  { element: 'crombolo-device', open: askingDevice, buttons: ['Allow', 'Decline'] },
  {
    element: 'crombolo-agent',
    open: (page: Page) => new Lookups(page).agentRequest(),
    buttons: ['Allow', 'Decline'],
  },
  { element: 'crombolo-remote-approval', open: askingPush, buttons: ['Approve', 'Decline'] },
]

for (const { element, open, buttons } of PAGES)
  test(`${element} can be read and answered at any size, with circles only where they belong`, async ({
    page,
  }) => {
    await signIn(page)
    const address = await open(page)
    await page.goto(address)
    const asking = page.locator(element)
    await expect(asking.getByRole('button', { name: 'Decline' })).toBeVisible()
    const controls = [
      asking.getByRole('heading'),
      ...(await asking.getByRole('radio').all()),
      ...buttons.map((name) => asking.getByRole('button', { name, exact: true })),
    ]
    for (const [width, height] of [
      [1616, 900],
      [1616, 360],
      [844, 390],
      [390, 844],
      [320, 420],
      [320, 256],
      [720, 450],
    ] as const) {
      await page.setViewportSize({ width, height })
      for (const control of controls) {
        await control.scrollIntoViewIfNeeded()
        // Scrolling stops part of a pixel short, which is 2% of a radio button.
        await expect(control).toBeInViewport({ ratio: 0.95 })
        await control.click({ trial: true })
      }
    }

    const circles = asking.locator('.circles')
    await expect(circles).toBeVisible()
    await expect(circles).toHaveAttribute('aria-hidden', 'true')
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(circles).toBeHidden()
    await page.emulateMedia({ forcedColors: 'none' })
    await page.evaluate(() => localStorage.setItem('umb-theme-alias', 'umb-high-contrast-theme'))
    await page.reload()
    await expect(controls[0] as (typeof controls)[number]).toBeVisible()
    await expect(circles).toHaveCount(0)
    await expect(asking).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  })

test('a code that is not waiting marks its field, and says what to do', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('404')
  await signIn(page)
  await page.goto('/crombolo/device')
  await page.getByRole('textbox', { name: 'The code your terminal shows' }).fill('WRONG-CODE')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('alert')).toContainText('Start the sign-in again')
  await expect(page.locator('uui-input#code')).toHaveClass('mistyped')
})
