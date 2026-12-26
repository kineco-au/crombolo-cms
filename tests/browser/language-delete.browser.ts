/**
 * Story 839: deleting a language in use says what goes with it and waits for an answer, asks
 * again where something was added meanwhile, and leaves the list without it.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const id = Math.random().toString(36).slice(2, 7)
const ISO = 'cy-GB'

test('a language is deleted once what is in it has been shown', async ({ page, diagnostics }) => {
  // What the second question is for.
  diagnostics.allowed.push('409')
  await signIn(page)
  const word = async (name: string) => {
    const made = await page.request.post(`${API}/dictionary`, {
      data: {
        name: `${name}-${id}`,
        parent: null,
        translations: [{ isoCode: ISO, translation: name }],
      },
    })
    expect(made.status(), await made.text()).toBe(201)
  }
  await page.request.post(`${API}/language`, {
    data: {
      isoCode: ISO,
      name: 'Welsh (United Kingdom)',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    },
  })
  await word('helo')

  await page.goto('/crombolo/section/settings/workspace/language-root')
  await settle(page)
  const row = page.locator('uui-table-row', { hasText: 'Welsh (United Kingdom)' })
  await row.locator('uui-button').first().click()
  const dialog = page.getByRole('dialog', { name: 'Delete Welsh (United Kingdom)?' })
  await expect(dialog.getByText('Deleted for good')).toBeVisible()
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Dictionary words' })).toContainText(
    '1',
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toHaveCount(1)

  await row.locator('uui-button').first().click()
  await expect(dialog).toBeVisible()
  await word('hwyl')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(
    'What is in Welsh (United Kingdom) has changed.',
  )
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Dictionary words' })).toContainText(
    '2',
  )
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toHaveCount(0)
  expect((await page.request.get(`${API}/language/${ISO}`)).status()).toBe(404)
})
