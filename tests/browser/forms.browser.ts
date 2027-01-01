/**
 * A page's form picker against the real back office (story 749): the site's forms, their fields,
 * what is stored, and what it says of a choice it cannot show.
 */
import type { Page } from '@playwright/test'
import {
  CONTACT_FORM,
  expect,
  inMain,
  saveInWorkspace,
  signIn,
  test,
  type Working,
  workInWorkspace,
} from './fixtures.ts'

const MADE_FORMS = '/crombolo/crombolo/api/forms/made-forms'
const API = '/crombolo/management/api/v1'

/** A page made in a workspace, whose picker holds a value. */
async function pageHolding(page: Page, { headers }: Working, value: string): Promise<string> {
  const types = await (
    await page.request.get(`${API}/document-type/allowed-at-root?take=100`)
  ).json()
  const type = types.items.find((item: { name: string }) => item.name === 'Contact form test')
  const made = await page.request.post(`${API}/document`, {
    headers,
    data: {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: [{ alias: 'enquiryForm', culture: null, segment: null, value }],
      variants: [{ culture: null, segment: null, name: 'Contact form picker' }],
    },
  })
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}
const editing = (key: string) => `/crombolo/section/content/workspace/document/edit/${key}`

/** The picker of the page open, and its parts. */
function pickerOf(page: Page) {
  const picker = page.locator('crombolo-form-picker')
  return {
    picker,
    select: picker.getByRole('combobox', { name: 'Form', exact: true }),
    fields: picker.locator('details .fields > li'),
    look: () => picker.getByText('View form fields', { exact: true }).click(),
  }
}

test('a page picks one of the site’s forms, sees its fields, and clears it', async ({ page }) => {
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const key = await pageHolding(page, workspace, CONTACT_FORM)
  const stored = async () => {
    const doc = await (
      await page.request.get(`${API}/document/${key}`, { headers: workspace.headers })
    ).json()
    return (
      doc.values.find((value: { alias: string }) => value.alias === 'enquiryForm')?.value ?? null
    )
  }
  // A save clicked while the page is still settling is ignored, so it is clicked until it lands.
  const savedAs = (value: string | null) =>
    expect(async () => {
      await Promise.all([
        page.waitForResponse(
          (r) => r.request().method() === 'PUT' && r.url().endsWith(`/document/${key}`),
          { timeout: 4_000 },
        ),
        saveInWorkspace(page).click(),
      ])
      expect(await stored()).toBe(value)
    }).toPass({ timeout: 15_000 })

  await page.goto(editing(key))
  const { picker, select, fields, look } = pickerOf(page)
  await expect(select).toHaveValue(CONTACT_FORM)
  for (const choice of ['No form', 'Stepped bookings', 'Table reservations', 'Write to the cove'])
    await expect(select).toContainText(choice)
  await expect(picker).toContainText('7 fields')
  await look()
  await expect(fields).toHaveCount(7)
  for (const caption of ['Name', 'Email', 'Subject', 'Company', 'Phone', 'Message'])
    await expect(picker.locator('details').getByText(caption, { exact: true })).toBeVisible()
  await expect(picker.locator('details')).toContainText('Trade and allocation')
  await expect(picker.locator('details')).toContainText('Required')

  await select.selectOption({ label: 'Stepped bookings' })
  await expect(select).toHaveValue('steppedBookings')
  await expect(picker).toContainText('4 fields')
  await expect(picker.locator('.fields > li > span')).toHaveText([
    'Guest',
    'Occasion',
    'Company',
    'Notes',
  ])
  await savedAs('steppedBookings')

  // The save above re-renders the picker, which can put the choice back as it lands.
  await expect(async () => {
    await select.selectOption({ label: 'No form' })
    await expect(picker.locator('details')).toHaveCount(0, { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await savedAs(null)
})

test('a page keeps the Library element it named before, and says what it cannot show', async ({
  page,
  diagnostics,
}) => {
  // Its own on every try: a retry finds the one before still here.
  const name = `Cove – Trade ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const inLibrary = await (
    await page.request.get(`${API}/document-type/allowed-in-library?skip=0&take=100`)
  ).json()
  const block = inLibrary.items.find((item: { name: string }) => item.name === 'Form block')
  const element = await inMain(page, (headers) =>
    page.request.post(`${API}/element`, {
      headers,
      data: {
        documentType: { id: block.id },
        parent: null,
        values: [{ alias: 'form', culture: null, segment: null, value: CONTACT_FORM }],
        variants: [{ culture: null, segment: null, name }],
      },
    }),
  )
  expect(element.status()).toBe(201)
  const trade = element.headers()['umb-generated-resource'] as string
  const down = await inMain(page, (headers) =>
    page.request.put(`${API}/element/${trade}/unpublish`, { headers, data: { cultures: null } }),
  )
  expect(down.status(), await down.text()).toBe(200)
  const url = editing(await pageHolding(page, workspace, trade))

  await page.goto(url)
  const { picker, select, fields, look } = pickerOf(page)
  await expect(select).toHaveValue(trade)
  await expect(select).toContainText(`${name} (not published)`)
  await expect(picker).toContainText('Not published yet')
  const published = await inMain(page, (headers) =>
    page.request.post('/crombolo/crombolo/api/publishing/bring-back', {
      headers,
      data: { page: trade },
    }),
  )
  expect(published.status()).toBe(200)
  await page.goto(url)
  await expect(picker).toContainText('7 fields')
  await look()
  await expect(fields).toHaveCount(7)

  // A choice removed after the page was saved stays until it is cleared.
  await page.route(`**${MADE_FORMS}`, (route) =>
    route.fulfill({ json: { items: [], elements: [] } }),
  )
  await page.goto(url)
  await expect(select).toHaveValue(trade)
  await expect(picker).toContainText('The selected form is no longer available.')
  await expect(picker.locator('details')).toHaveCount(0)
  await select.selectOption({ label: 'No form' })
  await expect(picker).toContainText('This site has no forms yet.')
  await page.unroute(`**${MADE_FORMS}`)

  diagnostics.allowed.push(`503 GET ${MADE_FORMS}`, 'status of 503 (Service Unavailable)')
  await page.route(`**${MADE_FORMS}`, (route) => route.fulfill({ status: 503, json: {} }))
  await page.goto(url)
  await expect(picker).toContainText('The list of forms could not be loaded.')
})
