/**
 * Story 867: with the History tab open, the bar at the foot holds the restore buttons and no
 * saving ones, for a page, a Library item and a media item, in a workspace, and in Main, where
 * *Edit in workspace* is what gives way. Leaving the tab brings the bar's own buttons back, with what was typed.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'

interface Item {
  kind: 'document' | 'element' | 'media'
  key: string
}

const variants = (name: string) => [{ culture: null, segment: null, name }]

const text = (alias: string, value: string) => ({ alias, culture: null, segment: null, value })

/** A page, a Library item and a media folder, each saved once more, in a workspace where one is named. */
async function savedTwice(page: Page, workspace?: string): Promise<Item[]> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const home = types.items.find((t) => t.name === 'Home Page')?.id
  const items: Item[] = []
  for (const [kind, type, values] of [
    ['document', { documentType: { id: home }, template: null }, [text('title', 'Welcome')]],
    ['element', { documentType: { id: QUOTE } }, [text('body', 'Measure twice')]],
    ['media', { mediaType: { id: FOLDER } }, []],
  ] as const) {
    const name = `Bar ${crypto.randomUUID().slice(0, 8)}`
    const made = await page.request.post(`${API}/${kind}`, {
      data: { ...type, parent: null, values, variants: variants(name) },
    })
    expect(made.status(), await made.text()).toBe(201)
    const key = made.headers()['umb-generated-resource'] as string
    const saved = await page.request.put(`${API}/${kind}/${key}`, {
      headers: { 'if-match': '*', ...(workspace ? { 'crombolo-workspace': workspace } : {}) },
      data: {
        ...(kind === 'document' ? { template: null } : {}),
        values,
        variants: variants(`${name} again`),
      },
    })
    expect(saved.status(), await saved.text()).toBeLessThan(300)
    items.push({ kind, key })
  }
  return items
}

const addressOf = ({ kind, key }: Item) =>
  `/crombolo/section/${{ document: 'content', element: 'library', media: 'media' }[kind]}/workspace/${kind}/edit/${key}`

async function holdsOneOrTheOther(page: Page, item: Item, inside?: string) {
  await page.goto(addressOf(item))
  await settle(page)
  if (inside) await expect(workspaceSwitch(page)).toContainText(inside, { timeout: 30_000 })
  const bar = page.locator('umb-workspace-footer')
  const saving = bar.getByRole('button', {
    name: inside ? /^(Save|Publish|More$)/ : /^Edit in workspace/,
  })
  const restoring = bar.getByRole('button', { name: /^Restore/ })
  const name = page.locator('#name-input input')
  await expect(saving.first()).toBeVisible({ timeout: 30_000 })
  await expect(restoring).toHaveCount(0)
  if (inside) await name.fill('Typed and not saved')

  await page.getByRole('tab', { name: 'History' }).last().click()
  const versions = page
    .locator('crombolo-history-tab, crombolo-media-history-tab')
    .getByRole('region', { name: 'Versions' })
    .getByRole('button')
  // A Library item's publish is a version of its own, beside the save it publishes.
  const publishes = item.kind === 'element' ? (inside ? 1 : 2) : 0
  await expect(versions).toHaveCount(2 + publishes, { timeout: 30_000 })
  await versions.last().click()
  await expect(restoring.last()).toBeVisible()
  await expect(saving).toHaveCount(0)

  await page.getByRole('tab', { name: 'Info' }).last().click()
  await expect(saving.first()).toBeVisible()
  await expect(restoring).toHaveCount(0)
  if (inside) await expect(name).toHaveValue('Typed and not saved')
}

test('in a workspace', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const opened = await page.request.post(WORKSPACES, {
    data: { name: `Bars ${crypto.randomUUID().slice(0, 8)}` },
  })
  expect(opened.status(), await opened.text()).toBe(201)
  const { key, name } = (await opened.json()) as { key: string; name: string }
  const items = await savedTwice(page, key)
  await page.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    { key, name },
  )
  for (const item of items) await holdsOneOrTheOther(page, item, name)
})

test('in Main', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  for (const item of await savedTwice(page)) await holdsOneOrTheOther(page, item)
})
