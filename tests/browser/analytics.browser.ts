/**
 * Story 602: Plausible set up in Settings, a published page that loads it only once the
 * visitor agrees, the page's Analytics tab and Insights' Top pages, then the setup removed.
 */
import type { Page } from '@playwright/test'
import { API } from './accessibility-screens.ts'
import { expect, PLAUSIBLE_URL, settle, signIn, test } from './fixtures.ts'

/** A Home Page made and published for this test: answers its key and address. */
async function publishedPage(page: Page, name: string) {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=20`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const home = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const { defaultTemplate } = (await (
    await page.request.get(`${API}/document-type/${home.id}`)
  ).json()) as { defaultTemplate: { id: string } | null }
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: home.id },
      template: defaultTemplate,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  expect(
    (
      await page.request.put(`${API}/document/${key}/publish`, { data: { publishSchedules: [] } })
    ).status(),
  ).toBe(200)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  return { key, path: new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname }
}

test('set up in Settings, counted once the visitor agrees, and read beside the page', async ({
  page,
  browser,
}) => {
  await signIn(page)
  const name = `Counted ${Date.now().toString(36)}`
  const { key, path } = await publishedPage(page, name)

  await page.goto('/crombolo/section/settings/dashboard/analytics')
  await settle(page)
  const settings = page.locator('crombolo-analytics-settings')
  await expect(settings.getByRole('heading', { name: 'Analytics' })).toBeVisible()
  await settings.getByText('Plausible', { exact: true }).click()
  await settings.getByLabel('Site', { exact: true }).fill('harbour.example')
  await expect(settings.getByText('PLAUSIBLE_API_KEY')).toBeVisible()
  await settings.getByRole('button', { name: 'Save' }).click()
  await expect(settings.getByText('Connected', { exact: true })).toBeVisible()
  await expect(settings.getByText('Set in the environment')).toBeVisible()
  await expect(settings.getByLabel('API key')).toHaveCount(0)
  await expect(settings.getByText(PLAUSIBLE_URL)).toBeVisible()
  await settings.getByRole('button', { name: 'Check' }).click()
  await expect(settings.getByRole('status')).toHaveText('Connected.')

  // A visitor: the loader is on the page, and nothing is fetched from the tool until they agree.
  const visitor = await browser.newContext()
  try {
    const tab = await visitor.newPage()
    const fromTool: string[] = []
    tab.on('request', (request) => {
      if (request.url().startsWith(PLAUSIBLE_URL)) fromTool.push(request.url())
    })
    await tab.goto(path)
    await expect(tab.locator('h1')).toHaveText(name)
    await expect(tab.locator('script[src^="/crombolo/analytics/"]')).toHaveCount(1)
    await tab.waitForLoadState('networkidle')
    expect(fromTool).toEqual([])
    expect(await tab.evaluate(() => document.documentElement.dataset.counted)).toBeUndefined()
    await tab.evaluate(() =>
      (
        window as unknown as { crombolo: { analytics: { allow(): void } } }
      ).crombolo.analytics.allow(),
    )
    await expect
      .poll(() => tab.evaluate(() => document.documentElement.dataset.counted))
      .toBe('yes')
    expect(fromTool).toEqual([`${PLAUSIBLE_URL}/js/script.js`])
    await expect(tab.locator(`script[src="${PLAUSIBLE_URL}/js/script.js"]`)).toHaveAttribute(
      'data-domain',
      'harbour.example',
    )
  } finally {
    await visitor.close()
  }

  // The page's Analytics tab.
  await page.goto(
    `/crombolo/section/content/workspace/document/edit/${key}/invariant/view/analytics`,
  )
  const figures = page.locator('crombolo-analytics-tab')
  await expect(figures.getByText('1,985').first()).toBeVisible({ timeout: 30_000 })
  await expect(figures.getByText('Where visitors came from')).toBeVisible()
  await expect(figures.getByText('Phone')).toBeVisible()
  await figures.locator('uui-select[label="Period"] select').selectOption('7')
  await expect(figures.getByText('1,985').first()).toBeVisible()

  // Insights' Top pages, each linking to its tab.
  await page.goto('/crombolo/section/insights/view/top-pages')
  const top = page.locator('crombolo-top-pages')
  await expect(top.getByRole('heading', { name: 'Top pages' })).toBeVisible({ timeout: 30_000 })
  await expect(top.getByText('/no-such-page')).toBeVisible()
  await expect(page.locator('crombolo-insights-tree').getByText('Top pages')).toBeVisible()

  // Removed, after asking: nothing more is counted.
  await page.goto('/crombolo/section/settings/dashboard/analytics')
  await settings.getByRole('button', { name: 'Remove' }).click()
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog.getByText('Pages stop counting visits.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(settings.getByText('Removed.')).toBeVisible()
  const after = await (await page.request.get(path)).text()
  expect(after).not.toContain('/crombolo/analytics/')
  await page.request.delete(`${API}/document/${key}`).catch(() => {})
})
