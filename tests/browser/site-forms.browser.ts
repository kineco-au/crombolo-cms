/**
 * Story 741: a form drawn as a component, in three steps. Next has the server check the step
 * shown; one whose fields are all hidden is skipped, and one refused says why and stays.
 * Drawn by a template of a workspace's, so that Main's pages are left as the suite has them.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const VIEW = `import SteppedBookings from '../forms/steppedBookings.tsx'

export default function HomePage() {
  return (
    <html lang="en">
      <head><title>Book</title></head>
      <body>
        <main><SteppedBookings /></main>
        <script src="/crombolo/forms.js" defer></script>
      </body>
    </html>
  )
}
`

/** A published home page of the test's own, and its address. */
async function publishHome(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Booking' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  return new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname
}

test('a form in three steps skips a hidden one, and stays on one the server refuses', async ({
  page,
}) => {
  await signIn(page)
  const name = `Stepped ${Math.random().toString(36).slice(2, 7)}`
  const path = await publishHome(page, name)
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const saved = await page.request.put(TEMPLATE, {
    headers: { 'crombolo-workspace': workspace },
    data: { content: VIEW },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)
  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)

  const form = page.locator('form[data-form="steppedBookings"]')
  const step = (title: string) => form.getByRole('group', { name: title })
  const next = form.getByRole('button', { name: 'Next' })
  const book = form.getByRole('button', { name: 'Book' })
  await expect(step('Who is coming')).toBeVisible({ timeout: 20_000 })
  await expect(step('Anything else')).toBeHidden()
  await expect(book).toBeHidden()

  await next.click()
  await expect(form.getByRole('alert')).toHaveText('Guest is required')
  await expect(step('Who is coming')).toBeVisible()

  await form.getByLabel('Guest').fill('Ada')
  await next.click()
  await expect(step('Anything else')).toBeVisible()
  await expect(step('Your business')).toBeHidden()
  await expect(book).toBeVisible()
  await expect(next).toBeHidden()

  await form.getByRole('button', { name: 'Back' }).click()
  await expect(step('Who is coming')).toBeVisible()
  await form.getByLabel('Occasion').selectOption('Business')
  await next.click()
  await expect(step('Your business')).toBeVisible()
  await next.click()
  await expect(form.getByRole('alert')).toHaveText('Company is required')
  await form.getByLabel('Company').fill('Acme')
  await next.click()
  await expect(step('Anything else')).toBeVisible()
})
