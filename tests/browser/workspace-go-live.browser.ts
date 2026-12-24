/**
 * Story 788: a workspace is scheduled from *Publish*, its time is changed and taken off from its
 * screen, and an item in it is read only while it waits.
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

test('a workspace is given a time, another one, and none', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const NAME = `Spring ${word}`
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const opened = await page.request.post(WORKSPACES, { data: { name: NAME } })
  const workspace = ((await opened.json()) as { key: string }).key
  const doc = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    template: unknown
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ culture: string | null; segment: string | null; name: string }>
  }
  const revision = (await page.request.get(`${API}/document/${key}`)).headers().etag
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { 'crombolo-workspace': workspace, ...(revision ? { 'if-match': revision } : {}) },
    data: {
      template: doc.template,
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: 'New prices' } : v)),
      variants: doc.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    },
  })
  expect(saved.ok(), await saved.text()).toBe(true)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=publish`)
  await settle(page)
  const place = page.locator('crombolo-workspaces-page')
  await place.getByRole('button', { name: 'Publish', exact: true }).click()
  const dialog = publishDialog(page)
  await expect(dialog.getByRole('group', { name: 'Go live' })).toBeVisible()
  await expect(dialog.getByLabel('Now')).toBeChecked()
  await dialog.getByLabel('At a scheduled time').check()
  const schedule = dialog.getByRole('button', { name: 'Schedule', exact: true })
  await expect(schedule).toBeDisabled()
  await dialog.getByLabel('Date', { exact: true }).fill('2020-01-06')
  await dialog.getByLabel('Time', { exact: true }).fill('08:00')
  await schedule.click()
  await expect(dialog.getByRole('alert')).toHaveText('Pick a time in the future.')
  await dialog.getByLabel('Date', { exact: true }).fill('2090-01-02')
  await schedule.click()
  await expect(dialog).toHaveCount(0)

  await expect(place).toContainText('Goes live Monday 2 January 2090, 08:00', { timeout: 30_000 })
  await expect(place).toContainText('· 1 change')
  await expect(place.getByText('Scheduled', { exact: true })).toBeVisible()
  await expect(page.locator('crombolo-workspaces-list')).toContainText(
    '2 Jan 2090, 08:00 · 1 change',
  )

  await place.getByRole('button', { name: 'Change time' }).click()
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue('2090-01-02')
  await expect(dialog.getByLabel('Time', { exact: true })).toHaveValue('08:00')
  await dialog.getByLabel('Time', { exact: true }).fill('09:30')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(place).toContainText('Goes live Monday 2 January 2090, 09:30', { timeout: 30_000 })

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
  await place.getByRole('button', { name: 'Unschedule' }).click()
  await expect(place.getByRole('button', { name: 'Publish', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await expect(place).not.toContainText('Goes live')
  const now = (await (await page.request.get(`${WORKSPACES}/${workspace}`)).json()) as {
    state: string
    goLive?: unknown
  }
  expect([now.state, now.goLive ?? null]).toEqual(['open', null])
})
