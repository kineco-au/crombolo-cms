/**
 * Story 741: a form drawn as a component, in three steps. Next has the server check the step
 * shown; one whose fields are all hidden is skipped, and one refused says why and stays.
 * Drawn by a template of a workspace's, so that Main's pages are left as the suite has them.
 * Story 742: one sent to its action, refused and then accepted.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

const VIEW = `import { SteppedBookings } from '../forms/steppedBookings.tsx'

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

/** Opens the site of a workspace of the test's own, its home page drawn by `VIEW`. */
async function openDrawn(page: Page, files: Record<string, string> = {}) {
  const name = `Forms ${Math.random().toString(36).slice(2, 7)}`
  const path = await publishHome(page, name)
  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  for (const [file, content] of Object.entries({ ...files, '/content-types/homePage.tsx': VIEW })) {
    const saved = await page.request.put(`${API}/partial-view/${encodeURIComponent(file)}`, {
      headers: { 'crombolo-workspace': workspace },
      data: { content },
    })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }
  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
}

test('a form in three steps skips a hidden one, and stays on one the server refuses', async ({
  page,
  diagnostics,
}) => {
  // Each step refused is a request the browser logs.
  diagnostics.allowed.push(
    '422 POST /crombolo/actions/keep-entries',
    'status of 422 (Unprocessable Entity)',
  )
  await signIn(page)
  await openDrawn(page)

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

const ACTIONS = `import { formAction, ok } from '@crombolo/crombolo/server'
import { steppedBooking } from '../content-types/steppedBooking.type.ts'

export const book = formAction(steppedBooking, async (entry) =>
  entry.values.guest === 'Nobody' ? entry.refuse({ guest: 'Say who is coming.' }) : entry.accept(),
)
export const save = () => ok('saved')
export const remove = () => ok('removed')
`
const SENT = `import { defineForm } from '@crombolo/crombolo'
import { book } from '../actions/notes.ts'
import { steppedBooking } from '../content-types/steppedBooking.type.ts'

export const SteppedBookings = defineForm(
  { name: 'Stepped bookings', type: steppedBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? <p>Your table is booked.</p> : <>{fields.guest}{fields.notes}{submit('Book')}</>,
)
`

test('a form sent to its action is refused with what was typed, then accepted', async ({
  page,
}) => {
  await signIn(page)
  await openDrawn(page, { '/actions/notes.ts': ACTIONS, '/forms/steppedBookings.tsx': SENT })
  const form = page.locator('form[data-form="steppedBookings"]')
  await expect(form.getByLabel('Guest')).toBeVisible({ timeout: 20_000 })
  await form.getByLabel('Guest').fill('Nobody')
  await form.getByLabel('Notes').fill('By the window')
  await form.getByRole('button', { name: 'Book' }).click()
  await expect(form.locator('[data-field="guest"]').getByRole('alert')).toHaveText(
    'Say who is coming.',
  )
  await expect(form.getByLabel('Notes')).toHaveValue('By the window')

  await form.getByLabel('Guest').fill('Ada')
  await form.getByRole('button', { name: 'Book' }).click()
  await expect(page.getByText('Your table is booked.')).toBeVisible()
  // Off the live site, the card says what was kept for the visit.
  await expect(page.getByText('Store an entry in Stepped bookings')).toBeVisible()
})
