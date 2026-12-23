/**
 * Story 744: an entry a visitor sent, found in its form's table in the Inbox, opened in the
 * form's words, and approved. Story 745: one approved whose next step failed says so, and is tried
 * again.
 */
import type { Page } from '@playwright/test'
import { expect, FAILED_BOOKINGS, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const FORMS_API = '/crombolo/crombolo/api/forms'

/** A form of the test's own, which waits for approval. */
async function makeForm(page: Page) {
  const alias = `table${Math.random().toString(36).slice(2, 7)}`
  const key = crypto.randomUUID()
  const name = `Table ${alias}`
  const field = (alias: string, type: string, caption: string, rest = {}) => ({
    alias,
    type,
    caption,
    values: [],
    accept: [],
    ...rest,
  })
  const created = await page.request.put(FORMS_API, {
    data: {
      key,
      alias,
      name,
      storeEntries: true,
      requiresApproval: true,
      messageOnSubmit: 'We will write to you.',
      pages: [
        {
          groups: [
            {
              columns: 1,
              fields: [
                field('notes', 'longAnswer', 'Anything else?'),
                field('guest', 'shortAnswer', 'Your name'),
                field('phone', 'shortAnswer', 'Telephone', { sensitive: true }),
              ],
            },
          ],
        },
      ],
      handlers: [],
    },
  })
  expect(created.status(), await created.text()).toBe(200)
  return { key, name }
}

/** A published page that draws a form, and its address. */
async function publishForm(page: Page, form: { key: string; name: string }): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((type) => type.name === 'Contact form test')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'enquiryForm', culture: null, segment: null, value: form.key }],
      variants: [{ culture: null, segment: null, name: form.name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)
  const url = async () =>
    (
      (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
        urlInfos: Array<{ url: string }>
      }>
    )[0]?.urlInfos[0]?.url
  await expect.poll(url).toBeTruthy()
  return (await url()) as string
}

test('an entry a visitor sent is in its form’s table, opens in its words, and is approved', async ({
  page,
}) => {
  await signIn(page)
  const form = await makeForm(page)
  await page.goto(await publishForm(page, form))
  await page.getByLabel('Your name').fill('Ada Lovelace')
  await page.getByLabel('Telephone').fill('01632 960001')
  await page.locator('main form button[type="submit"]').click()
  await expect(page.getByText('We will write to you.')).toBeVisible()

  await page.goto(`/crombolo/section/inbox/view/items?kind=entry&form=${form.key}`)
  const inbox = page.locator('crombolo-inbox')
  const table = inbox.getByRole('table', { name: form.name })
  await expect(table.getByRole('columnheader')).toHaveText(['Your name', 'State', 'Received'], {
    timeout: 30_000,
  })
  await expect(table.getByRole('row')).toHaveCount(2)
  await expect(table).toContainText('Waiting')

  await table.getByRole('link', { name: 'Ada Lovelace' }).click()
  await expect(inbox.getByRole('heading', { name: form.name })).toBeVisible()
  const answer = (label: string) =>
    inbox.locator('dl > div').filter({ hasText: label }).locator('dd')
  await expect(answer('Your name')).toHaveText('Ada Lovelace')
  // An administrator holds See sensitive answers, and reads it in the open entry alone.
  await expect(answer('Telephone')).toHaveText('01632 960001')

  await inbox.getByRole('button', { name: 'Approve' }).click()
  await expect(inbox.getByRole('status')).toHaveText('Approved.')
  await expect(inbox.locator('uui-tag')).toHaveText('Approved')
  await inbox.getByRole('button', { name: 'Back to the list' }).click()
  await expect(inbox).toContainText('Nothing to show.')

  await page.goto(`/crombolo/section/inbox/view/items?kind=entry&show=everything&form=${form.key}`)
  await expect(table.getByRole('row')).toHaveCount(2, { timeout: 30_000 })
  await expect(table).toContainText('Approved')
  await page.request.delete(`${FORMS_API}/${form.key}`)
})

test('an approved entry whose next step failed says why, and is tried again', async ({
  page,
}, testInfo) => {
  // One of its own at each try, as one tried again has not failed.
  const guest = FAILED_BOOKINGS[testInfo.retry % FAILED_BOOKINGS.length] as string
  await signIn(page)
  await page.goto(
    `/crombolo/section/inbox/view/items?kind=entry&show=everything&form=steppedBookings&search=${encodeURIComponent(guest)}`,
  )
  const inbox = page.locator('crombolo-inbox')
  const row = inbox
    .getByRole('table', { name: 'Stepped bookings' })
    .getByRole('row')
    .filter({ hasText: guest })
  await expect(row.locator('uui-tag')).toHaveText(['Approved', 'Failed'], { timeout: 30_000 })

  await row.getByRole('link', { name: guest }).click()
  const failed = inbox.locator('crombolo-inbox-item').getByRole('status')
  await expect(failed).toContainText('Approved, but the next step failed')
  await expect(failed).toContainText('The table was taken.')
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(inbox.getByText('Trying again.')).toBeVisible()
  await expect(failed).toHaveCount(0)
  await expect(inbox.locator('uui-tag')).toHaveText('Approved')

  await inbox.getByRole('button', { name: 'Back to the list' }).click()
  await expect(row.locator('uui-tag')).toHaveText(['Approved'])
})
