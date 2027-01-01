/**
 * Story 726: on a workspace's site, a form posts to an action wrapped whole in
 * `interceptable`, which registers a member and changes the page. The same visit sees the
 * page changed and the card listing both; another browser sees neither.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const SHOP = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export const sell = interceptable(async (form, { site }) => {
  const member = await site().members.register({ email: String(form.get('email')), name: 'Ada' })
  const page = await site().content.update(String(form.get('key')), { values: { title: 'Sold' } })
  return ok(member.isOk() && page.isOk() ? 'done' : 'refused')
})
`

test('a wrapped action’s writes are seen by its visit alone', async ({ page, browser }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Scratch ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'For sale' }],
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
  const path = new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname

  const made = await page.request.post(WORKSPACES, { data: { name: `Shop ${name}` } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const withForm = `import * as shop from '../actions/shop.ts'
${template.content.replace(
  '<main>',
  `<main><form action={shop.sell}><input type="hidden" name="key" value={model.key} /><label>Your e-mail <input name="email" /></label><button>Buy</button></form>`,
)}`
  const shop = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: { name: 'shop.ts', parent: { path: '/actions' }, content: SHOP },
  })
  expect(shop.status(), await shop.text()).toBe(201)
  const saved = await page.request.put(partial('/content-types/homePage.tsx'), {
    headers: inside,
    data: { content: withForm },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  await expect(page.getByRole('heading', { name: 'For sale' })).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('Your e-mail').fill('ada@example.test')
  await page.getByRole('button', { name: 'Buy' }).click()

  await expect(page.getByRole('heading', { name: 'Sold' })).toBeVisible({ timeout: 20_000 })
  const card = page.getByRole('dialog', { name: 'Intercepted, not performed' })
  await expect(card).toBeVisible()
  await expect(card.getByText('Register a member')).toBeVisible()
  await expect(card.getByText('ada@example.test')).toBeVisible()
  await expect(card.getByText('Change a page')).toBeVisible()
  await card.getByRole('button', { name: 'Close' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sold' })).toBeVisible()

  // Another browser, let into the same workspace's site, sees the page as it is.
  const context = await browser.newContext()
  const other = await context.newPage()
  await signIn(other)
  const theirs = await other.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(theirs.status(), await theirs.text()).toBe(200)
  await other.goto(((await theirs.json()) as { url: string }).url)
  await expect(other.getByRole('heading', { name: 'For sale' })).toBeVisible({ timeout: 20_000 })
  await expect(other.getByRole('dialog', { name: 'Intercepted, not performed' })).toHaveCount(0)
  await context.close()

  // Nothing was written: Main's page is as it was, and nobody has the e-mail address.
  const live = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  expect(live.values.find((v) => v.alias === 'title')?.value).toBe('For sale')
  const members = (await (
    await page.request.get(`${API}/filter/member?filter=ada%40example.test&skip=0&take=10`)
  ).json()) as { total: number }
  expect(members.total).toBe(0)
})
