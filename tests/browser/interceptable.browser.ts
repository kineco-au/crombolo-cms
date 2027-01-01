/**
 * Story 725: a form on a workspace's site posts to an action that wraps its email in
 * `interceptable`. The page it returns to lists what was intercepted, the card closes with
 * its own button, and the next page does not show it again. A template that wraps an
 * operation shows the card on the page it rendered.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const DRAFT_NOTES = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export async function save(form) {
  const to = String(form.get('name') ?? '')
  const sent = await interceptable('Send an email', async () => ({ id: 'real' }), {
    shows: { to, subject: 'Welcome' },
    whenIntercepted: () => ({ id: 'intercepted' }),
  })
  return ok(\`Sent \${sent.id}\`)
}

export function remove() {
  return ok('removed')
}
`

/** A published home page of the test's own, and its address: `/` is whichever page the suite put first. */
async function publishHome(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Intercepting' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  return new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname
}

test('after a post on a workspace’s site, the page lists what was intercepted', async ({
  page,
}) => {
  await signIn(page)
  const name = `Intercepted ${Math.random().toString(36).slice(2, 7)}`
  const path = await publishHome(page, name)

  const made = await page.request.post(WORKSPACES, { data: { name: `Mail ${name}` } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const withForm = `import { actionState } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'
${template.content.replace(
  '<main>',
  `<main><p id="answer">{String(actionState(notes.save)?.value ?? '')}</p><form action={notes.save}><label>Your name <input name="name" /></label><button>Send</button></form>`,
)}`
  for (const [file, content] of [
    ['/actions/notes.ts', DRAFT_NOTES],
    ['/content-types/homePage.tsx', withForm],
  ] as const) {
    const saved = await page.request.put(partial(file), { headers: inside, data: { content } })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }

  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  await page.getByLabel('Your name').fill('ada@example.test')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#answer')).toHaveText('Sent intercepted', { timeout: 20_000 })

  const card = page.getByRole('dialog', { name: 'Intercepted, not performed' })
  await expect(card).toBeVisible()
  await expect(card.getByText('Send an email')).toBeVisible()
  await expect(card.getByText('{"to":"ada@example.test","subject":"Welcome"}')).toBeVisible()
  await card.getByRole('button', { name: 'Close' }).click()
  await expect(card).toBeHidden()

  // Gone on the next page.
  await page.reload()
  await expect(page.getByLabel('Your name')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Intercepted, not performed' })).toHaveCount(0)
})

test('a page whose template wraps an operation lists it on a workspace’s site', async ({
  page,
}) => {
  await signIn(page)
  const name = `Viewed ${Math.random().toString(36).slice(2, 7)}`
  const path = await publishHome(page, name)
  const made = await page.request.post(WORKSPACES, { data: { name: `Views ${name}` } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const counting = `import { interceptable } from '@crombolo/crombolo/server'
${template.content
  .replace('export default function', 'export default async function')
  .replace(
    '<main>',
    `<main><p id="viewed">{await interceptable('Count a page view', async () => 'counted', { shows: 'the home page', whenIntercepted: () => 'not counted' })}</p>`,
  )}`
  const saved = await page.request.put(partial('/content-types/homePage.tsx'), {
    headers: inside,
    data: { content: counting },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  await expect(page.locator('#viewed')).toHaveText('not counted', { timeout: 20_000 })
  const card = page.getByRole('dialog', { name: 'Intercepted, not performed' })
  await expect(card).toBeVisible()
  await expect(card.getByText('Count a page view')).toBeVisible()
  await expect(card.getByText('the home page')).toBeVisible()
})
