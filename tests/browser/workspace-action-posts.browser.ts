/**
 * Story 724: a form and its action changed together in a workspace. On the workspace's site
 * the form posts to the workspace's action, which answers on the page; the live site's
 * action is Main's, even from the browser holding the workspace's cookie.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const DRAFT_NOTES = `import { ok } from '@crombolo/common'

export function save(form, { workspace }) {
  return ok(\`Saved \${String(form.get('name') ?? '')} in \${workspace}\`)
}

export function remove() {
  return ok('removed')
}
`

test("a form changed with its action posts to the workspace's action on its site", async ({
  page,
  browser,
}) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Posts ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Posting' }],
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

  const made = await page.request.post(WORKSPACES, { data: { name: `Form ${name}` } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  expect(template.content).toContain('<main>')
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

  // The workspace's site, at the site's own address, by its cookie.
  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  await page.goto(((await opening.json()) as { url: string }).url)
  await page.getByLabel('Your name').fill('Ada')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#answer')).toHaveText(`Saved Ada in Form ${name}`, {
    timeout: 20_000,
  })

  // A form the live site drew carries no field: Main's action, though this browser holds the cookie.
  const mains = await page.request.post('/crombolo/actions/notes.save', {
    multipart: { name: 'Ada' },
    headers: { accept: 'application/json' },
  })
  expect(await mains.json()).toEqual({ ok: true, value: 'saved' })

  // A visitor of the live site sees Main's page, with no form of the workspace's.
  const visitor = await browser.newContext()
  const live = await visitor.newPage()
  await live.goto(path)
  await expect(live.getByLabel('Your name')).toHaveCount(0)
  await visitor.close()
})
