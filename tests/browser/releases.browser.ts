/**
 * Story 790: a release is made from the Releases tab with a conflict settled, waits, takes a
 * workspace out, and is published; a workspace is added to one from its own page.
 */
import type { Page } from '@playwright/test'
import { expect, publishDialog, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function homePage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Prices' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const live = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(live.status(), await live.text()).toBeLessThan(300)
  return key
}

/** A workspace in which the page has another title. */
async function changed(page: Page, name: string, key: string, title: string): Promise<string> {
  const opened = await page.request.post(WORKSPACES, { data: { name } })
  const workspace = ((await opened.json()) as { key: string }).key
  const read = await page.request.get(`${API}/document/${key}`)
  const doc = (await read.json()) as {
    template: unknown
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ culture: string | null; segment: string | null; name: string }>
  }
  const revision = read.headers().etag
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { 'crombolo-workspace': workspace, ...(revision ? { 'if-match': revision } : {}) },
    data: {
      template: doc.template,
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v)),
      variants: doc.variants.map(({ culture, segment, name: called }) => ({
        culture,
        segment,
        name: called,
      })),
    },
  })
  expect(saved.ok(), await saved.text()).toBe(true)
  return workspace
}

test('a release is made, its conflict settled, and published', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const [spring, pricing, footer] = [`Spring ${word}`, `Pricing ${word}`, `Footer ${word}`]
  const NAME = `January ${word}`
  await signIn(page)
  const home = await homePage(page, `Home ${word}`)
  const about = await homePage(page, `About ${word}`)
  await changed(page, spring, home, 'Spring sale on now')
  await changed(page, pricing, home, 'New lower prices')
  const last = await changed(page, footer, about, 'New footer')

  await page.goto('/crombolo/section/releases')
  await settle(page)
  const place = page.locator('crombolo-releases-section')
  await place.getByRole('button', { name: 'New release' }).click()
  await place.getByLabel('Name', { exact: true }).fill(NAME)
  await place.getByRole('checkbox', { name: spring }).check()
  await place.getByRole('checkbox', { name: pricing }).check()
  await expect(place.getByText('1 conflict')).toBeVisible()
  await place.getByRole('radio', { name: spring }).check()
  await place.getByRole('button', { name: 'Create', exact: true }).click()

  const release = place.getByRole('article', { name: NAME })
  await expect(release.getByText('Ready', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(release).toContainText(spring)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${last}`)
  await settle(page)
  const workspace = page.locator('crombolo-workspaces-page')
  await workspace.getByRole('button', { name: 'Add to release' }).click()
  const adding = page.getByRole('dialog', { name: 'Add to release' })
  await adding.getByRole('radio', { name: NAME }).check()
  await adding.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(adding).toHaveCount(0)
  await expect(workspace.getByRole('link', { name: NAME })).toBeVisible({ timeout: 30_000 })
  await expect(workspace.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)

  await workspace.getByRole('link', { name: NAME }).click()
  await release.getByRole('button', { name: `Take out ${footer}` }).click()
  await expect(release).not.toContainText(footer, { timeout: 30_000 })

  await release.getByRole('button', { name: 'Publish', exact: true }).click()
  const dialog = publishDialog(page)
  await expect(dialog).toContainText('2 workspaces')
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(release.getByText('Published', { exact: true })).toBeVisible({ timeout: 30_000 })
  const live = (await (await page.request.get(`${API}/document/${home}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  expect(live.values.find((v) => v.alias === 'title')?.value).toBe('Spring sale on now')
})
