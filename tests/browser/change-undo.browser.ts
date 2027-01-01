/**
 * Story 833: a published workspace is reverted from its page. The dialog says what becomes of
 * each thing; the revert is a change of its own, and once it is published the page says so; and
 * what was changed again since stands in the way.
 */
import type { Page } from '@playwright/test'
import { expect, publishNow, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const CHANGES = '/crombolo/crombolo/api/changes'

async function typeId(page: Page): Promise<string> {
  const { items } = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  return items.find((t) => t.name === 'Home Page')?.id as string
}

const titled = (name: string, title: string) => ({
  template: null,
  values: [{ alias: 'title', culture: null, segment: null, value: title }],
  variants: [{ culture: null, segment: null, name }],
})

/** Publishes a workspace doing `work`, and answers its change. */
async function published(page: Page, name: string, work: (key: string) => Promise<unknown>) {
  const { key } = (await (await page.request.post(WORKSPACES, { data: { name } })).json()) as {
    key: string
  }
  await work(key)
  const { findings } = (await (await page.request.get(`${WORKSPACES}/${key}/publish`)).json()) as {
    findings: Array<{ id: string }>
  }
  const done = await page.request.post(`${WORKSPACES}/${key}/publish`, {
    data: { accept: findings.map((f) => f.id) },
  })
  expect(done.status(), await done.text()).toBe(200)
  const { items } = (await (await page.request.get(CHANGES)).json()) as {
    items: Array<{ id: string; workspaceKey: string }>
  }
  return items.find((c) => c.workspaceKey === key)?.id as string
}

const made = async (page: Page, name: string, title: string, workspace: string) => {
  const answer = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': workspace },
    data: { ...titled(name, title), documentType: { id: await typeId(page) }, parent: null },
  })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.headers()['umb-generated-resource'] as string
}

const changed = async (page: Page, key: string, name: string, title: string, workspace: string) => {
  const headers = { 'crombolo-workspace': workspace }
  const read = await page.request.get(`${API}/document/${key}`, { headers })
  const answer = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
    data: titled(name, title),
  })
  expect(answer.status(), await answer.text()).toBe(200)
}

const titleOf = async (page: Page, key: string) => {
  const { values } = (await (await page.request.get(`${API}/document/${key}`)).json()) as {
    values: Array<{ alias: string; value: unknown }>
  }
  return values.find((v) => v.alias === 'title')?.value
}

const openPublished = async (page: Page, change: string) => {
  // The address it had among the workspaces until story 1149, which leads to its page.
  await page.goto(`/crombolo/section/content/workspaces?view=published&change=${change}`)
  await page.waitForURL(/content\/changes\?change=/)
  await settle(page)
  await expect(page.locator('crombolo-change-page h1')).toBeVisible({ timeout: 20_000 })
}

test('a published workspace is reverted from its page, unless it was changed again since', async ({
  page,
}) => {
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const [about, offers] = [`About ${word}`, `Offers ${word}`]
  let key = ''
  await published(page, `First ${word}`, async (space) => {
    key = await made(page, about, 'Welcome', space)
  })
  const sale = await published(page, `Sale ${word}`, async (space) => {
    await changed(page, key, about, 'Sale on', space)
    await made(page, offers, 'Offers', space)
  })
  const hours = await published(page, `Hours ${word}`, (space) =>
    changed(page, key, about, 'Open late', space),
  )

  const revert = page
    .locator('crombolo-change-page')
    .getByRole('button', { name: 'Revert', exact: true })
  const dialog = page.locator('dialog.crombolo-undo-dialog')
  await openPublished(page, sale)
  await revert.click()
  await expect(dialog).toContainText(`Sale ${word} can't be reverted`)
  await expect(dialog.locator('li')).toHaveText([`${about}Hours ${word}`])
  await dialog.getByRole('button', { name: 'Close' }).click()

  await openPublished(page, hours)
  await revert.click()
  await expect(dialog).toContainText(`Revert Hours ${word}?`)
  await expect(dialog.locator('li')).toHaveText([`${about}Goes back`])
  await dialog.getByRole('button', { name: 'Revert', exact: true }).click()
  // It makes a change to publish, and nothing changes until then.
  await expect(page.locator('crombolo-change-page h1')).toHaveText(`Revert of Hours ${word}`, {
    timeout: 20_000,
  })
  expect(await titleOf(page, key)).toBe('Open late')
  await publishNow(page)
  await expect.poll(() => titleOf(page, key), { timeout: 20_000 }).toBe('Sale on')

  await openPublished(page, hours)
  const head = page.locator('crombolo-change-page .head')
  await expect(head).toContainText(`Reverted by Revert of Hours ${word}`, { timeout: 20_000 })
  await expect(revert).toHaveCount(0)
})
