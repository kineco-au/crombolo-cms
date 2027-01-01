/**
 * Story 827 on the Next.js Harbourstone, whose app is at an address of its own: its home page in the
 * preview window, a click that opens the field, and a save the app draws. `scripts/next-smoke.ts` runs
 * it against the built app, in CI when the browser suite runs.
 */
import { expect, type Page } from '@playwright/test'

const API = '/crombolo/management/api/v1'
const PATIENT = { timeout: 30_000 }

export async function previewInApp(
  page: Page,
  { cms, app, login, password }: { cms: string; app: string; login: string; password: string },
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${cms}/crombolo`)
  await page.locator('input[name="username"]').fill(login)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible(PATIENT)

  // A page live in Main is changed in a workspace.
  const url = await page.evaluate(async (api) => {
    const opened = await fetch('/crombolo/crombolo/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Cliff-side words' }),
    })
    if (!opened.ok) throw new Error(`The workspace was not made: ${await opened.text()}`)
    const { key, name } = await opened.json()
    sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name }))
    const read = async (path: string) =>
      (await fetch(`${api}/${path}`, { headers: { 'crombolo-workspace': key } })).json()
    const home = (await read('tree/document/root?skip=0&take=1')).items[0].id
    return (await read(`document/${home}/preview-url?providerAlias=cromboloAppPreview`)).url
  }, API)
  await page.goto(`${cms}/crombolo/${url}`)

  const frame = page.frameLocator('umb-preview iframe')
  const said = frame.getByText(/^A cliff-side distillery/).first()
  await expect(said).toBeVisible(PATIENT)
  await expect
    .poll(() => page.frames().some((one) => one.url().startsWith(app)), PATIENT)
    .toBe(true)
  const tools = page.getByRole('switch', { name: 'Page tools' })
  if ((await tools.getAttribute('aria-checked', PATIENT)) !== 'true') await tools.click()
  const panel = page.getByRole('region', { name: 'Page tools' })
  await expect(panel.getByRole('button', { name: 'Pick from page' })).toHaveAttribute(
    'aria-pressed',
    'true',
    PATIENT,
  )

  await said.scrollIntoViewIfNeeded()
  const words = (await said.textContent())?.trim() as string
  const field = panel.frameLocator('iframe[title="Edit"]').locator('textarea').first()
  // The app says it is there before it is told what to look for.
  await expect(async () => {
    const box = await said.boundingBox()
    await page.mouse.click((box?.x ?? 0) + 12, (box?.y ?? 0) + 12)
    await expect(field).toHaveValue(words, { timeout: 5_000 })
    await expect(field).toBeFocused({ timeout: 5_000 })
  }).toPass(PATIENT)

  const changed = 'Previewed in the app, beside its fields.'
  await field.fill(changed)
  await panel
    .frameLocator('iframe[title="Edit"]')
    .getByRole('button', { name: 'Save', exact: true })
    .first()
    .click()
  await expect(frame.getByText(changed).first()).toBeVisible(PATIENT)

  // The live site, in a tab of the same browser, has neither the change nor the script.
  const live = await page.context().newPage()
  try {
    await live.goto(app)
    await expect(live.getByText(words).first()).toBeVisible(PATIENT)
    await expect(live.getByText(changed)).toHaveCount(0)
    await expect(live.locator('script[src*="/crombolo/page-tools.js"]')).toHaveCount(0)
  } finally {
    await live.close()
  }
}
