/**
 * Story 750: a field an extension makes, in the type designer. It is picked among the data types
 * with a setting of every kind, kept through a save and a reload, and still there, said to be
 * unavailable, and kept by a save while its extension is off.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const TYPE = '/crombolo/section/content/structure/workspace/document-type'
const EXTENSION = 'acme-forms'

/** A name of the test's own, so that a run again beside another finds nothing of its. */
const typeName = `Delivery ${Math.random()
  .toString(36)
  .replace(/[^a-z]/g, '')
  .slice(0, 5)}`

const settingsOf = (page: Page) => page.locator('crombolo-form-field-modal')
const row = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Fields' }).getByRole('listitem').filter({ hasText: name })

const turn = async (page: Page, to: 'enable' | 'disable') => {
  const answer = await page.request.post(`/crombolo/crombolo/api/bundles/${to}`, {
    data: { id: EXTENSION },
  })
  expect(answer.status(), await answer.text()).toBe(200)
}

/** The name of a type or a field, before its alias in the same box. */
const nameOf = (place: Locator) =>
  place.locator('umb-input-with-alias').getByRole('textbox').first()

/** The file of the type that is open, its lines as one. */
const source = async (page: Page, headers: Record<string, string>) => {
  const key = /document-type\/edit\/([0-9a-f-]{36})/.exec(page.url())?.[1]
  const answer = await page.request.get(`/crombolo/crombolo/api/types/${key}/files`, { headers })
  expect(answer.status(), await answer.text()).toBe(200)
  const { source } = (await answer.json()) as { source: { content: string } }
  return source.content.replace(/\s+/g, ' ')
}
const save = async (page: Page) => {
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/document-type') &&
      ['POST', 'PUT'].includes(response.request().method()),
  )
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect((await saved).ok()).toBe(true)
}

test.afterEach(async ({ page }) => {
  await turn(page, 'enable')
})

test('is picked with its settings, kept, and unavailable while its extension is off', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  await page.goto(`${TYPE}/create/parent/document-type-root/null/form`)
  await nameOf(page.locator('umb-content-type-workspace-editor-header')).fill(typeName)
  const settings = settingsOf(page)
  const submit = settings.getByRole('button', { name: 'Submit' })

  await page.getByRole('button', { name: 'Add a field' }).click()
  await nameOf(settings).fill('Contact')
  await settings.getByLabel('Data type').selectOption({ label: 'Textstring' })
  await submit.click()
  await expect(settings).toHaveCount(0)

  // Among the data types, under its extension's name, and not without what it must have.
  await page.getByRole('button', { name: 'Add a field' }).click()
  await nameOf(settings).fill('Post code')
  const types = settings.getByLabel('Data type')
  await expect(types.locator('optgroup[label="Acme Forms"] option').first()).toHaveText('Postcode')
  await types.selectOption({ label: 'Postcode' })
  await expect(settings.getByLabel('Maximum length')).toHaveCount(0)
  await expect(submit).toBeDisabled()
  await settings.getByRole('textbox', { name: 'Country' }).fill('AU')
  await settings.getByLabel('Offer address lookup').check()
  await settings.getByLabel('Digits').fill('4')
  await settings.getByLabel('Zones').fill('NSW, ACT')
  await submit.click()
  await expect(settings).toHaveCount(0)
  await expect(row(page, 'Post code')).toContainText('Postcode')
  await save(page)
  await expect(page).toHaveURL(/\/document-type\/edit\//)

  const expectSettings = async () => {
    await row(page, 'Post code').getByRole('button').first().click()
    await expect(types.locator('option:checked')).toHaveText('Postcode')
    await expect(settings.getByRole('textbox', { name: 'Country' })).toHaveValue('AU')
    await expect(settings.getByLabel('Offer address lookup')).toBeChecked()
    await expect(settings.getByLabel('Digits')).toHaveValue('4')
    await expect(settings.getByLabel('Zones')).toHaveValue('NSW, ACT')
  }
  const written =
    /extensionField\('acme-forms\/postcode', \{ country: 'AU', lookup: true, digits: 4, zones: \['NSW', 'ACT'\],? \}\)/
  await page.reload()
  await expectSettings()
  await settings.getByRole('button', { name: 'Close' }).click()
  expect(await source(page, headers)).toMatch(written)

  // Off, it is there and says so; another of its settings changed, it keeps what it had.
  await turn(page, 'disable')
  await page.reload()
  await expect(row(page, 'Post code')).toContainText('Unavailable')
  await row(page, 'Post code').getByRole('button').first().click()
  await expect(types.locator('option:checked')).toHaveText('acme-forms/postcode (unavailable)')
  await expect(settings.getByRole('textbox', { name: 'Country' })).toHaveCount(0)
  await settings.getByRole('textbox', { name: 'Description' }).fill('Where to send it')
  await submit.click()
  await expect(settings).toHaveCount(0)
  await save(page)
  await page.reload()
  await expect(row(page, 'Post code')).toContainText('Unavailable')
  const kept = await source(page, headers)
  expect(kept).toMatch(written)
  expect(kept).toContain("description: 'Where to send it'")

  await turn(page, 'enable')
  await page.reload()
  await expect(row(page, 'Post code')).toContainText('Postcode')
  await expectSettings()
})
