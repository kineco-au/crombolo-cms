/**
 * Story 1217: a writer's screens ask only for what a writer may read, so nothing is refused behind
 * them. `diagnostics` fails a test on any answer of 400 or more.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, someoneIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const ENTRIES = '/crombolo/crombolo/api/form-entries'

async function aPage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

/** The paths a screen asked for while `open` ran and it settled. */
async function asked(page: Page, open: () => Promise<unknown>): Promise<string[]> {
  const paths: string[] = []
  const note = (request: { url(): string }) => void paths.push(new URL(request.url()).pathname)
  page.on('request', note)
  await open()
  await settle(page)
  page.off('request', note)
  return paths
}

test('a writer opens Content, a page and the Inbox, and nothing is refused', async ({
  page,
  browser,
  diagnostics,
}) => {
  await signIn(page)
  const key = await aPage(page, 'Opening hours')
  const writer = await someoneIn(page, 'writer', 'Maya Chen')
  const maya = await (await browser.newContext()).newPage()
  diagnostics.attach(maya)
  await signIn(maya, writer)
  await maya.goto('/crombolo/section/content')
  await settle(maya)
  const info = `/crombolo/section/content/workspace/document/edit/${key}/invariant/view/info`
  const read = await asked(maya, async () => {
    await maya.goto(info)
    await expect(maya.locator('umb-document-workspace-view-info')).toBeVisible({ timeout: 30_000 })
  })
  expect(read.filter((path) => path.endsWith('/files'))).toEqual([])
  const inbox = await asked(maya, () => maya.goto('/crombolo/section/inbox/view/items'))
  expect(inbox).toContain('/crombolo/crombolo/api/inbox')
  expect(inbox).not.toContain(ENTRIES)
  await maya.context().close()

  // Someone who may read them has both, as before.
  await page.goto(info)
  await expect(page.locator('uui-button[label="Edit template"]')).toBeVisible({ timeout: 30_000 })
  const theirs = await asked(page, () => page.goto('/crombolo/section/inbox/view/items'))
  expect(theirs).toContain(ENTRIES)
})
