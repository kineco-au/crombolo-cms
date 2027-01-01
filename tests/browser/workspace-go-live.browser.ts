/**
 * Stories 788 and 1116: a workspace is published, or given a time that is changed and taken off,
 * in *Scheduling* on its own screen, with no dialog; an item in it is read only while it waits.
 * Story 1117: one that puts a page up is given a time to take it down as well.
 */
import type { Page } from '@playwright/test'
import { expect, publishNow, scheduling, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function homePage(page: Page, name: string, workspace?: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    headers: workspace ? { 'crombolo-workspace': workspace } : {},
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
  if (workspace) return key
  const live = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(live.status(), await live.text()).toBeLessThan(300)
  return key
}

/** A workspace in which the page has another title. */
async function changed(page: Page, name: string, key: string): Promise<string> {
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
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: 'New prices' } : v)),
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

test('a workspace is published now, in Scheduling', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const workspace = await changed(page, `Now ${word}`, key)
  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}`)
  await expect(scheduling(page)).toContainText('1 page goes live', { timeout: 30_000 })
  await publishNow(page)
  await expect(page).toHaveURL(/content\/changes\?change=[0-9a-f-]+/, { timeout: 15_000 })
  const live = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  expect(live.values.find((v) => v.alias === 'title')?.value).toBe('New prices')
})

test('a workspace is given a time, another one, and none', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const NAME = `Spring ${word}`
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const workspace = await changed(page, NAME, key)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=publish`)
  await settle(page)
  const place = page.locator('crombolo-workspaces-page')
  const section = scheduling(page)
  await expect(section.getByLabel('Now')).toBeChecked({ timeout: 30_000 })
  await section.getByRole('group', { name: 'Publish', exact: true }).getByLabel('At a time').check()
  const schedule = section.getByRole('button', { name: 'Schedule', exact: true })
  await expect(schedule).toBeDisabled()
  const date = section.getByLabel('Publish, date')
  const time = section.getByLabel('Publish, time')
  await date.fill('2020-01-06')
  await time.fill('08:00')
  await schedule.click()
  await expect(section.getByRole('alert')).toHaveText('Pick a time in the future.')
  await date.fill('2090-01-02')
  await schedule.click()

  await expect(section).toContainText('2 Jan 2090, 08:00', { timeout: 30_000 })
  await expect(place.getByText('Scheduled', { exact: true })).toBeVisible()
  await expect(page.locator('crombolo-workspaces-list')).toContainText(
    '2 Jan 2090, 08:00 · 1 change',
  )

  await section.getByRole('button', { name: 'Change times' }).click()
  await expect(date).toHaveValue('2090-01-02')
  await expect(time).toHaveValue('08:00')
  await time.fill('09:30')
  await schedule.click()
  await expect(section).toContainText('2 Jan 2090, 09:30', { timeout: 30_000 })
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  await page.evaluate(
    ([at, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key: at, name })),
    [workspace, NAME],
  )
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await expect(page.locator('crombolo-sent-banner')).toContainText(
    'Scheduled, so it can’t be changed.',
    { timeout: 30_000 },
  )

  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}`)
  await settle(page)
  await section.getByRole('button', { name: 'Unschedule' }).click()
  await expect(section.getByRole('button', { name: 'Publish', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await expect(section).not.toContainText('2090')
  const now = (await (await page.request.get(`${WORKSPACES}/${workspace}`)).json()) as {
    state: string
    goLive?: unknown
  }
  expect([now.state, now.goLive ?? null]).toEqual(['open', null])
})

test('a workspace that puts a page up is given a time to unpublish it', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const NAME = `Offer ${word}`
  await signIn(page)
  const old = await homePage(page, `Prices ${word}`)
  const edits = await changed(page, `Edits ${word}`, old)
  const opened = await page.request.post(WORKSPACES, { data: { name: NAME } })
  const workspace = ((await opened.json()) as { key: string }).key
  await homePage(page, `Summer ${word}`, workspace)

  const section = scheduling(page)
  const unpublish = section.getByRole('group', { name: 'Unpublish' })
  await page.goto(`/crombolo/section/content/workspaces?workspace=${edits}&view=publish`)
  await expect(section.getByRole('button', { name: 'Publish' })).toBeVisible({ timeout: 30_000 })
  await expect(unpublish).toHaveCount(0)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=publish`)
  await settle(page)
  await expect(unpublish.getByLabel('No time')).toBeChecked({ timeout: 30_000 })
  await expect(section).toContainText('The same page')
  await section.getByRole('group', { name: 'Publish', exact: true }).getByLabel('At a time').check()
  await section.getByLabel('Publish, date').fill('2090-01-05')
  await section.getByLabel('Publish, time').fill('08:00')
  await unpublish.getByLabel('At a time').check()
  const schedule = section.getByRole('button', { name: 'Schedule', exact: true })
  await expect(schedule).toBeDisabled()
  await section.getByLabel('Unpublish, date').fill('2090-01-04')
  await section.getByLabel('Unpublish, time').fill('18:00')
  await schedule.click()
  await expect(section.getByRole('alert')).toHaveText(
    'Pick a time to unpublish after the time to publish.',
  )
  await section.getByLabel('Unpublish, date').fill('2090-01-31')
  await schedule.click()
  await expect(section).toContainText('5 Jan 2090, 08:00', { timeout: 30_000 })
  await expect(section).toContainText('31 Jan 2090, 18:00')

  const releases = page.locator('crombolo-releases-section')
  await page.goto('/crombolo/section/releases?scheduled=1')
  const row = releases.getByRole('listitem').filter({ hasText: NAME })
  await expect(row).toContainText('1 page new · until 31 Jan 2090, 18:00', { timeout: 30_000 })

  const live = await page.request.post(`${WORKSPACES}/${workspace}/publish`, { data: {} })
  expect(live.ok(), await live.text()).toBe(true)
  await page.reload()
  await expect(row).toContainText(`${NAME}, until`, { timeout: 30_000 })
  await expect(row).toContainText('31 Jan 2090, 18:00')
  await expect(row).toContainText('1 page unpublished')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})
