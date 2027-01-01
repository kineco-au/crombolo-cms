/**
 * Story 803: Logs in Page tools. What a workspace's page and a form posted in its preview
 * wrote is listed; a line selects its component, a post's opens it in Activity, and *Show
 * everything* is remembered.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test('Logs lists what a preview’s page and its posts wrote', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = unique('Lines')
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string

  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', {
    data: { name: unique('Logging') },
  })
  expect(opened.ok()).toBe(true)
  const inside = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const action = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: {
      name: 'logged-notes.ts',
      parent: { path: '/actions' },
      content: `import { after, ok } from '@crombolo/crombolo/server'

export async function logNote(form) {
  console.log('Asked to keep', String(form.get('note')))
  after(async () => {
    await new Promise((done) => setTimeout(done, 400))
    console.log('Kept it afterwards')
  })
  return ok({})
}
`,
    },
  })
  expect(action.status(), await action.text()).toBeLessThan(300)
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: {
      content: `import { logNote } from '../actions/logged-notes.ts'\nconst Priced = () => { console.warn('No price for Rye'); return <p>Rye</p> }\n${content.replace(
        '</main>',
        '<Priced /><form action={logNote}><input name="note" aria-label="Note" /><button>Keep the note</button></form></main>',
      )}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  const frame = page.frameLocator('umb-preview iframe')
  await expect(frame.getByLabel('Note')).toBeVisible({ timeout: 30_000 })

  await page.getByRole('switch', { name: 'Page tools' }).click()
  const panel = page.getByRole('region', { name: 'Page tools' })
  await panel.getByRole('tab', { name: 'Logs' }).click()
  const lines = panel.getByRole('listitem')
  const price = lines.filter({ hasText: 'No price for Rye' })
  await expect(price).toContainText('Warning', { timeout: 20_000 })
  await price.getByRole('button', { name: 'Priced' }).click()
  await panel.getByRole('tab', { name: 'Components' }).click()
  await expect(panel.getByRole('treeitem', { name: /Priced/, selected: true })).toBeVisible()
  await panel.getByRole('tab', { name: 'Logs' }).click()

  await frame.getByLabel('Note').fill('Two loaves')
  await frame.getByRole('button', { name: 'Keep the note' }).click()
  const asked = lines.filter({ hasText: 'Asked to keep Two loaves' })
  await expect(asked).toHaveCount(1, { timeout: 20_000 })
  await expect(lines.filter({ hasText: 'Kept it afterwards' })).toHaveCount(1, { timeout: 20_000 })

  await panel.getByRole('button', { name: 'Warnings' }).click()
  await expect(asked).toHaveCount(0)
  await expect(price).not.toHaveCount(0)
  await panel.getByRole('button', { name: 'All' }).click()

  await asked.getByRole('button', { name: /logNote, posted/ }).click()
  await expect(panel.getByRole('tab', { name: 'Activity' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(panel.getByRole('button', { name: /logNote/ }).first()).toHaveAttribute(
    'aria-expanded',
    'true',
  )

  await panel.getByRole('tab', { name: 'Logs' }).click()
  const everything = panel.getByRole('switch', { name: 'Show everything' })
  await expect(everything).toHaveAttribute('aria-checked', 'false')
  await everything.click()
  await page.reload()
  await panel.getByRole('tab', { name: 'Logs' }).click()
  await expect(everything).toHaveAttribute('aria-checked', 'true', { timeout: 30_000 })
})
