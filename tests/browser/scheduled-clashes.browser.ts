/**
 * Story 789: publishing a page in Main that a scheduled workspace changes is asked about first,
 * and a workspace scheduled after another settles what both change. Story 817: so is saving a
 * draft of a page it publishes.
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

/** Saves the page's title: in Main, gone ahead with there, or in a workspace. */
async function save(page: Page, key: string, title: string, workspace?: string) {
  const read = await page.request.get(`${API}/document/${key}`)
  const doc = (await read.json()) as {
    template: unknown
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ culture: string | null; segment: string | null; name: string }>
  }
  const revision = read.headers().etag
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: {
      ...(workspace ? { 'crombolo-workspace': workspace } : { 'crombolo-accept': 'scheduled' }),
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

test('a page in the way of a scheduled workspace is asked about, then published', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    '409',
    'changes this on 2 January 2090',
  )
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const spring = await workspace(page, `Spring ${word}`, key, 'Spring prices')
  await schedule(page, spring, '2090-01-02T08:00:00Z')
  await save(page, key, 'Fixed prices')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const publish = page.getByRole('button', { name: 'Save and publish', exact: true })
  await publish.click()
  const title = `Spring ${word} changes this on 2 January 2090`
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toContainText(`Prices ${word}: `)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await publish.click()
  await dialog.getByRole('button', { name: 'Publish anyway', exact: true }).click()
  await expect(dialog).toHaveCount(0)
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

test('a draft of a page a scheduled workspace publishes is asked about as it is saved', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    '409',
    'changes this on 2 January 2090',
  )
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Prices ${word}`)
  const spring = await workspace(page, `Spring ${word}`, key, 'Spring prices')
  await schedule(page, spring, '2090-01-02T08:00:00Z')

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await page.locator('umb-property-editor-ui-text-box #input').first().fill('Half done')
  const saving = page.locator('umb-workspace-footer').getByRole('button', {
    name: 'Save',
    exact: true,
  })
  await saving.click()
  const dialog = page.getByRole('dialog', { name: `Spring ${word} changes this on 2 January 2090` })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toContainText(`Prices ${word}`)
  await dialog.getByRole('button', { name: 'Save anyway', exact: true }).click()
  await expect(dialog).toHaveCount(0)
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
  await place.getByRole('button', { name: 'Publish', exact: true }).click()
  const asked = publishDialog(page)
  await asked.getByLabel('At a scheduled time').check()
  await asked.getByLabel('Date', { exact: true }).fill('2090-02-02')
  await asked.getByLabel('Time', { exact: true }).fill('08:00')
  await asked.getByRole('button', { name: 'Schedule', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: `1 conflict with Spring ${word}` })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  const own = dialog.getByRole('radio', { name: `Pricing ${word}` })
  await expect(own).toBeChecked()
  await expect(dialog).toContainText('New lower prices')
  await expect(dialog).toContainText('Spring sale on now')
  await dialog.getByRole('radio', { name: `Spring ${word}` }).check()
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(place).toContainText('Goes live Thursday 2 February 2090, 08:00', {
    timeout: 30_000,
  })

  // The other taken off its time, it is asked again.
  const off = await page.request.post(`${WORKSPACES}/${first}/unschedule`)
  expect(off.ok(), await off.text()).toBe(true)
  await page.reload()
  await settle(page)
  await expect(place).toContainText('Can’t be published', { timeout: 60_000 })
  await place.getByRole('button', { name: 'Settle', exact: true }).click()
  await expect(place.getByRole('button', { name: 'Settle', exact: true })).toHaveCount(0, {
    timeout: 30_000,
  })
})
