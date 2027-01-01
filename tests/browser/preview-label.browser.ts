/**
 * Story 757: someone who opened a preview link into a workspace sees, with no script, that the
 * page is a preview, on a phone above the card listing what was intercepted, and *Exit preview*
 * takes them to the same page on the live site with no label.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const NOTES = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export async function save() {
  await interceptable('Send an email', () => {}, { shows: 'To hello@example.test' })
  return ok('sent')
}

export function remove() {
  return ok('removed')
}
`

test('a preview link’s holder sees the label, above the card on a phone, and leaves the preview', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Labelled ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Labelled' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const document = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${document}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)

  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok(), await made.text()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const inside = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers: inside })
  ).json()) as { content: string }
  const withForm = `import * as notes from '../actions/notes.ts'
${template.content.replace('<main>', '<main><form action={notes.save}><button>Send a note</button></form>')}`
  for (const [file, content] of [
    ['/actions/notes.ts', NOTES],
    ['/content-types/homePage.tsx', withForm],
  ] as const) {
    const saved = await page.request.put(partial(file), { headers: inside, data: { content } })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
  }
  const asked = await page.request.post('/crombolo/crombolo/api/preview-link', {
    data: { document, workspace },
  })
  expect(asked.status(), await asked.text()).toBe(200)
  const link = new URL(((await asked.json()) as { url: string }).url)

  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 760 },
  })
  try {
    const visitor = await context.newPage()
    await visitor.goto(`${link.pathname}${link.search}`)
    const at = visitor.url()
    const label = visitor.getByRole('region', { name: 'Preview' })
    await expect(label.getByText(`Preview of ${name}`)).toBeVisible({ timeout: 20_000 })
    const bottomOf = async (box: Promise<{ y: number; height: number } | null>) => {
      const found = await box
      return found ? found.y + found.height : 0
    }
    expect(await bottomOf(label.boundingBox())).toBeCloseTo(746, 0)

    await visitor.getByRole('button', { name: 'Send a note' }).click()
    const card = visitor.getByRole('dialog', { name: 'Intercepted, not performed' })
    await expect(card).toBeVisible({ timeout: 20_000 })
    expect(await bottomOf(label.boundingBox())).toBeLessThan((await card.boundingBox())?.y ?? 0)
    await card.getByRole('button', { name: 'Close' }).click()
    await expect(card).toBeHidden()
    expect(await bottomOf(label.boundingBox())).toBeCloseTo(746, 0)

    await label.getByRole('button', { name: 'Exit preview' }).click()
    expect(visitor.url()).toBe(at)
    await expect(visitor.getByRole('heading', { name: 'Labelled' })).toBeVisible()
    await expect(visitor.getByRole('button', { name: 'Send a note' })).toHaveCount(0)
    await expect(label).toHaveCount(0)
    expect((await context.cookies()).map((c) => c.name)).not.toContain('crombolo_preview_link')
  } finally {
    await context.close()
  }
})
