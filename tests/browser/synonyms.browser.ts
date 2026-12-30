/**
 * Settings → Search, Synonyms, and Add synonym in Insights (story 596). The browser site's own
 * search takes none, so the API is answered here, as tests/synonyms.test.ts proves it answers.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workInWorkspace } from './fixtures.ts'

interface Group {
  id: string
  words: string[]
  culture: string | null
}

async function answering(page: Page, extra: Record<string, unknown> = {}) {
  const state = {
    items: [
      { id: 'one', words: ['delivery', 'shipping', 'postage'], culture: 'en-US' },
      { id: 'two', words: ['gift card', 'voucher'], culture: null },
    ] as Group[],
  }
  await page.route('**/crombolo/api/synonyms**', async (route) => {
    const request = route.request()
    const id = new URL(request.url()).pathname.split('/synonyms/')[1]
    const body = request.postDataJSON() as Omit<Group, 'id'> | null
    if (request.method() === 'POST') state.items.push({ ...(body as Group), id: 'three' })
    if (request.method() === 'PUT')
      state.items = state.items.map((g) => (g.id === id ? { ...g, ...body } : g))
    if (request.method() === 'DELETE') state.items = state.items.filter((g) => g.id !== id)
    await route.fulfill({
      json:
        request.method() === 'GET'
          ? {
              takes: true,
              answering: true,
              locked: false,
              languages: ['en-US'],
              ...state,
              ...extra,
            }
          : {},
    })
  })
  return state
}

const TAB = '/crombolo/section/settings/dashboard/search/synonyms'

test('synonyms are added, changed and removed in Settings → Search', async ({ page }) => {
  await signIn(page)
  await workInWorkspace(page)
  const state = await answering(page)
  await page.goto(TAB)
  await settle(page)
  const list = page.locator('crombolo-synonyms')
  const dialog = page.locator('crombolo-synonyms-modal')
  await expect(page.locator('crombolo-search-tool uui-tab[href$="/synonyms"]')).toHaveAttribute(
    'active',
    '',
  )
  await expect(list.getByText('postage')).toBeVisible()

  await list.getByRole('button', { name: 'Add synonyms' }).click()
  const word = dialog.getByRole('textbox', { name: 'Word or phrase' })
  const save = dialog.locator('uui-button[label="Save"]')
  await expect(save).toHaveAttribute('disabled', '')
  await word.fill('tour')
  await word.press('Enter')
  await word.fill('voucher')
  await word.press('Enter')
  await expect(dialog.getByText('“voucher” is already with gift card.')).toBeVisible()
  await word.fill('visit')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(list.getByText('visit')).toBeVisible()
  expect(state.items.at(-1)).toMatchObject({ words: ['tour', 'visit'], culture: null })

  await list.getByRole('button', { name: 'Edit gift card, voucher' }).click()
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await page
    .locator('umb-confirm-modal')
    .getByRole('button', { name: 'Remove', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(list.getByText('voucher')).toHaveCount(0)
})

test('a locked site’s are only read, and a site whose search takes none has no tab', async ({
  page,
}) => {
  await signIn(page)
  await answering(page, { locked: true })
  await page.goto(TAB)
  await settle(page)
  await expect(page.getByText('Content on this site is locked.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add synonyms' })).toHaveCount(0)

  await page.unrouteAll()
  await page.goto('/crombolo/section/settings/dashboard/search/site-search')
  await settle(page)
  await expect(page.locator('crombolo-search-tool uui-tab')).toHaveCount(2)
})

test('a phrase in Insights opens its synonyms, or new ones with it', async ({ page }) => {
  await signIn(page)
  await workInWorkspace(page)
  await answering(page)
  await page.route('**/crombolo/api/site-searches?**', (route) =>
    route.fulfill({
      json: {
        counting: true,
        total: 2,
        searches: 9,
        others: 0,
        cultures: ['en-US'],
        items: [
          { phrase: 'shipping', culture: 'en-US', times: 5, results: 2, filtered: false },
          { phrase: 'gift box', culture: 'en-US', times: 4, results: 0, filtered: false },
        ],
      },
    }),
  )
  await page.goto('/crombolo/section/insights')
  await settle(page)
  await expect(page.getByRole('link', { name: 'Edit synonyms: shipping' })).toBeVisible()
  await page.getByRole('link', { name: 'Add synonym: gift box' }).click()
  const dialog = page.locator('crombolo-synonyms-modal')
  await expect(dialog.locator('uui-dialog-layout[headline="Add synonyms"]')).toBeVisible()
  await expect(dialog.getByText('gift box')).toBeVisible()
  await expect(dialog.locator('uui-select').first()).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  // It stays open once the navigation that brought it has ended.
  await page.waitForTimeout(1_000)
  await expect(dialog.locator('uui-dialog-layout[headline="Add synonyms"]')).toBeVisible()
})
