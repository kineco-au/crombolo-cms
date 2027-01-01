/**
 * Story 790: a release is made from the Releases tab with a conflict settled, waits, takes a
 * workspace out, and is published; a workspace is added to one from its own page. Story 791: what
 * is scheduled is listed there, changed from the list, and then under Published. Story 920: a
 * release that deletes a page is published once that is ticked, and asked again where more goes.
 * Story 1027: so is what one of its workspaces does to another.
 */
import type { Page } from '@playwright/test'
import { expect, publishNow, scheduling, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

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

  await expect(scheduling(page)).toContainText('1 page goes live', { timeout: 30_000 })
  await publishNow(page)
  await expect(release.getByText('Published', { exact: true })).toBeVisible({ timeout: 30_000 })
  const live = (await (await page.request.get(`${API}/document/${home}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  expect(live.values.find((v) => v.alias === 'title')?.value).toBe('Spring sale on now')
})

test('what is scheduled is listed, and changed from the list', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const word = Math.random().toString(36).slice(2, 7)
  const [alone, held] = [`Alone ${word}`, `Held ${word}`]
  const NAME = `Refresh ${word}`
  await signIn(page)
  const one = await changed(page, alone, await homePage(page, `Alone page ${word}`), 'One')
  const two = await changed(page, held, await homePage(page, `Held page ${word}`), 'Two')

  await page.goto('/crombolo/section/releases')
  await settle(page)
  const list = page.locator('crombolo-releases-section')
  await expect(list.getByRole('button', { name: 'New release' })).toBeVisible()
  // Made elsewhere, each appears without a reload.
  const made = await page.request.post('/crombolo/crombolo/api/releases', {
    data: { name: NAME, workspaces: [two] },
  })
  expect(made.status(), await made.text()).toBe(201)
  const timed = await page.request.post(`${WORKSPACES}/${one}/publish`, {
    data: { at: '2090-03-01T09:00:00Z' },
  })
  expect(timed.ok(), await timed.text()).toBe(true)
  const row = (name: string) => list.getByRole('listitem').filter({ hasText: name })
  const tab = (name: string) => list.getByRole('link', { name, exact: true }).click()
  await expect(row(NAME)).toContainText('Ready', { timeout: 30_000 })
  await expect(row(alone)).toHaveCount(0)
  await tab('Scheduled')
  await expect(row(alone)).toContainText('1 Mar 2090, 09:00', { timeout: 30_000 })
  await expect(row(alone)).toContainText('1 page ')
  await expect(row(NAME)).toHaveCount(0)

  await tab('Releases')
  await list.getByRole('button', { name: `Publish ${NAME}` }).click()
  const section = scheduling(page)
  await section.getByLabel('At a time').check({ timeout: 30_000 })
  await section.getByLabel('Publish, date').fill('2090-04-10')
  await section.getByLabel('Publish, time').fill('08:00')
  await section.getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(section).toContainText('10 Apr 2090, 08:00', { timeout: 30_000 })
  await expect(section.getByRole('button', { name: 'Change time' })).toBeVisible()

  await page.goto('/crombolo/section/releases?scheduled=1')
  await expect(row(NAME)).toContainText('Release of 1 workspace', { timeout: 30_000 })
  const names = await list.getByRole('listitem').allTextContents()
  const at = (name: string) => names.findIndex((text) => text.includes(name))
  expect(at(alone)).toBeLessThan(at(NAME))
  await list.getByRole('button', { name: `Unschedule ${alone}` }).click()
  await expect(row(alone)).toHaveCount(0, { timeout: 30_000 })
  await list.getByRole('button', { name: `Unschedule ${NAME}` }).click()
  await expect(row(NAME)).toHaveCount(0, { timeout: 30_000 })
  await tab('Releases')
  await list.getByRole('button', { name: `Publish ${NAME}` }).click()
  await publishNow(page)
  await expect(
    list.getByRole('article', { name: NAME }).getByText('Published', { exact: true }),
  ).toBeVisible({ timeout: 30_000 })
  await page.goto('/crombolo/section/releases')
  await list.getByRole('link', { name: 'Published' }).click()
  await expect(list.getByRole('link', { name: NAME })).toBeVisible({ timeout: 30_000 })
})

test('what a release takes away is ticked, and again where more goes', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    '409 POST /crombolo/crombolo/api/releases/',
    'status of 409 (Conflict)',
  )
  const word = Math.random().toString(36).slice(2, 7)
  const NAME = `Tidy ${word}`
  await signIn(page)
  const above = await homePage(page, `Old ${word}`)
  const below = async (name: string) => {
    const types = (await (
      await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
    ).json()) as { items: Array<{ id: string; name: string }> }
    const made = await page.request.post(`${API}/document`, {
      data: {
        documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
        template: null,
        parent: { id: above },
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(made.status(), await made.text()).toBe(201)
  }
  await below(`First ${word}`)
  const opened = await page.request.post(WORKSPACES, { data: { name: `Clear ${word}` } })
  const workspace = ((await opened.json()) as { key: string }).key
  const deleted = await page.request.put(`${API}/document/${above}/move-to-recycle-bin`, {
    headers: { 'crombolo-workspace': workspace },
    data: {},
  })
  expect(deleted.ok(), await deleted.text()).toBe(true)
  const made = await page.request.post('/crombolo/crombolo/api/releases', {
    data: { name: NAME, workspaces: [workspace] },
  })
  expect(made.status(), await made.text()).toBe(201)

  await page.goto('/crombolo/section/releases')
  await settle(page)
  const list = page.locator('crombolo-releases-section')
  await list.getByRole('button', { name: `Publish ${NAME}` }).click()
  const section = scheduling(page)
  const publish = section.getByRole('button', { name: 'Publish', exact: true })
  await expect(section).toContainText('1 page goes with it', { timeout: 30_000 })
  await expect(publish).toBeDisabled()
  await below(`Second ${word}`)
  await section.getByRole('checkbox').check()
  await publish.click()
  await expect(section.getByRole('alert')).toContainText('with the 2 pages below it', {
    timeout: 30_000,
  })

  await expect(section).toContainText('2 pages go with it', { timeout: 30_000 })
  await expect(section.getByRole('checkbox')).not.toBeChecked()
  await section.getByRole('checkbox').check()
  await publish.click()
  await expect(
    list.getByRole('article', { name: NAME }).getByText('Published', { exact: true }),
  ).toBeVisible({ timeout: 30_000 })
})

test('what one workspace of a release does to another is ticked too', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    '409 POST /crombolo/crombolo/api/releases/',
    'status of 409 (Conflict)',
  )
  const word = Math.random().toString(36).slice(2, 7)
  const [NAME, spring, clear] = [`Both ${word}`, `Spring ${word}`, `Clear ${word}`]
  await signIn(page)
  const above = await homePage(page, `Old ${word}`)
  const opened = async (name: string) =>
    ((await (await page.request.post(WORKSPACES, { data: { name } })).json()) as { key: string })
      .key
  const [adds, bins] = [await opened(spring), await opened(clear)]
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const added = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': adds },
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: { id: above },
      values: [{ alias: 'title', culture: null, segment: null, value: 'New' }],
      variants: [{ culture: null, segment: null, name: `New ${word}` }],
    },
  })
  expect(added.status(), await added.text()).toBe(201)
  const binned = await page.request.delete(`${API}/document/${above}`, {
    headers: { 'crombolo-workspace': bins },
  })
  expect(binned.ok(), await binned.text()).toBe(true)
  const made = await page.request.post('/crombolo/crombolo/api/releases', {
    data: { name: NAME, workspaces: [adds, bins] },
  })
  expect(made.status(), await made.text()).toBe(201)

  await page.goto('/crombolo/section/releases')
  await settle(page)
  const list = page.locator('crombolo-releases-section')
  await list.getByRole('button', { name: `Publish ${NAME}` }).click()
  const section = scheduling(page)
  const publish = section.getByRole('button', { name: 'Publish', exact: true })
  await expect(section).toContainText(`In "${clear}", once "${spring}" is published`, {
    timeout: 30_000,
  })
  const ticks = section.getByRole('checkbox')
  await expect(ticks).toHaveCount(2)
  await ticks.first().check()
  await expect(publish).toBeDisabled()
  await ticks.last().check()
  await publish.click()
  await expect(
    list.getByRole('article', { name: NAME }).getByText('Published', { exact: true }),
  ).toBeVisible({ timeout: 30_000 })
})
