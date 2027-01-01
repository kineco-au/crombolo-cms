/**
 * Story 789: publishing a workspace that changes what a scheduled one does is asked about first,
 * and a workspace scheduled after another settles what both change, in *Scheduling*.
 */
import type { Page } from '@playwright/test'
import { expect, inMain, publishNow, scheduling, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function homePage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return await inMain(page, async (headers) => {
    const made = await page.request.post(`${API}/document`, {
      headers,
      data: {
        documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Prices' }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(made.status(), await made.text()).toBe(201)
    return made.headers()['umb-generated-resource'] as string
  })
}

/** Saves the page's title in a workspace. */
async function save(page: Page, key: string, title: string, workspace: string) {
  const read = await page.request.get(`${API}/document/${key}`)
  const doc = (await read.json()) as {
    template: unknown
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ culture: string | null; segment: string | null; name: string }>
  }
  const revision = read.headers().etag
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: {
      'crombolo-workspace': workspace,
      ...(revision ? { 'if-match': revision } : {}),
    },
    data: {
      template: doc.template,
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v)),
      variants: doc.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    },
  })
  expect(saved.ok(), await saved.text()).toBe(true)
}

const opens: string[] = []

// One left that can't be published is in the Inbox of every test after these.
test.afterEach(async ({ page }) => {
  for (const key of opens.splice(0)) {
    // Refused where it has no time; a scheduled one can't be discarded.
    await page.request.post(`${WORKSPACES}/${key}/unschedule`)
    const gone = await page.request.delete(`${WORKSPACES}/${key}`)
    expect(gone.ok(), await gone.text()).toBe(true)
  }
})

async function workspace(page: Page, name: string, key: string, title: string): Promise<string> {
  const opened = await page.request.post(WORKSPACES, { data: { name } })
  const made = ((await opened.json()) as { key: string }).key
  opens.push(made)
  await save(page, key, title, made)
  return made
}

async function schedule(page: Page, key: string, at: string) {
  const done = await page.request.post(`${WORKSPACES}/${key}/publish`, { data: { at } })
  expect(done.ok(), await done.text()).toBe(true)
}

test('a workspace in the way of a scheduled one is asked about, then published', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing', '409')
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const spring = await workspace(page, `Spring ${word}`, key, 'Spring prices')
  await schedule(page, spring, '2090-01-02T08:00:00Z')
  const fixed = await workspace(page, `Fixed ${word}`, key, 'Fixed prices')

  await page.goto(`/crombolo/section/content/workspaces?workspace=${fixed}&view=publish`)
  await settle(page)
  const section = scheduling(page)
  await publishNow(page)
  await expect(section).toContainText(`Spring ${word} changes`, { timeout: 30_000 })
  await expect(section).toContainText('2 January 2090')
  await section.getByRole('button', { name: 'Cancel', exact: true }).click()
  await publishNow(page)
  await section.getByRole('button', { name: 'Publish anyway', exact: true }).click()
  await expect(page).toHaveURL(/content\/changes\?change=[0-9a-f-]+/, { timeout: 30_000 })
  opens.splice(opens.indexOf(fixed), 1)
  await expect
    .poll(
      async () => {
        const now = (await (await page.request.get(`${WORKSPACES}/${spring}`)).json()) as {
          goLive?: { state: string }
        }
        return now.goLive?.state
      },
      { timeout: 60_000 },
    )
    .toBe('cannot-publish')
})

test('a workspace scheduled after another settles what both change', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing', '409')
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Offers ${word}`)
  const first = await workspace(page, `Spring ${word}`, key, 'Spring sale on now')
  await schedule(page, first, '2090-01-02T08:00:00Z')
  const second = await workspace(page, `Pricing ${word}`, key, 'New lower prices')

  await page.goto(`/crombolo/section/content/workspaces?workspace=${second}&view=publish`)
  await settle(page)
  const place = page.locator('crombolo-workspaces-page')
  const section = scheduling(page)
  await section.getByRole('group', { name: 'Publish', exact: true }).getByLabel('At a time').check()
  await section.getByLabel('Publish, date').fill('2090-02-02')
  await section.getByLabel('Publish, time').fill('08:00')
  const give = section.getByRole('button', { name: 'Schedule', exact: true })
  await give.click()

  await expect(
    section.getByRole('heading', { name: `1 conflict with Spring ${word}` }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(section.getByRole('radio', { name: `Pricing ${word}` })).toBeChecked()
  await expect(section).toContainText('New lower prices')
  await expect(section).toContainText('Spring sale on now')
  await section.getByRole('radio', { name: `Spring ${word}` }).check()
  await give.click()
  await expect(section).toContainText('2 Feb 2090, 08:00', { timeout: 30_000 })

  // The other taken off its time, it is asked again.
  const off = await page.request.post(`${WORKSPACES}/${first}/unschedule`)
  expect(off.ok(), await off.text()).toBe(true)
  await page.reload()
  await settle(page)
  await expect(place).toContainText('Can’t be published', { timeout: 60_000 })
  await section.getByRole('button', { name: 'Resolve', exact: true }).click()
  await expect(section.getByRole('button', { name: 'Resolve', exact: true })).toHaveCount(0, {
    timeout: 30_000,
  })
})
