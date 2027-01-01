/** Story 1302: a change whose undo is published offers no Undo, and offers it again once that is undone. */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const CHANGES = '/crombolo/crombolo/api/changes'

/** Publishes what waits in a workspace, or in a change, and answers the change it is then. */
async function publishes(page: Page, key: string): Promise<string> {
  const { findings } = (await (await page.request.get(`${WORKSPACES}/${key}/publish`)).json()) as {
    findings: Array<{ id: string }>
  }
  const done = await page.request.post(`${WORKSPACES}/${key}/publish`, {
    data: { accept: findings.map(({ id }) => id) },
  })
  expect(done.status(), await done.text()).toBe(200)
  const { items } = (await (await page.request.get(CHANGES)).json()) as {
    items: Array<{ id: string; workspaceKey: string }>
  }
  return items.find(({ workspaceKey }) => workspaceKey === key)?.id as string
}

/** A page made in a workspace, and published. */
async function published(page: Page, name: string): Promise<string> {
  const { items } = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const { key } = (await (await page.request.post(WORKSPACES, { data: { name } })).json()) as {
    key: string
  }
  const made = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': key },
    data: {
      template: null,
      documentType: { id: items.find((type) => type.name === 'Home Page')?.id },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  return publishes(page, key)
}

/** Undoes a change, and publishes the undo. */
async function undone(page: Page, change: string): Promise<string> {
  const answer = await page.request.post(`${CHANGES}/${change}/revert`, { data: {} })
  expect(answer.status(), await answer.text()).toBe(200)
  const { change: waits } = (await answer.json()) as { change: { key: string } }
  return publishes(page, waits.key)
}

test('Revert goes once the revert is published, and is back once that is reverted', async ({
  page,
}) => {
  const name = `Offered ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const first = await published(page, name)
  const change = page.locator('crombolo-change-page')
  const button = change.getByRole('button', { name: 'Revert', exact: true })
  const opened = async () => {
    await page.goto(`/crombolo/section/content/changes?change=${first}`)
    await settle(page)
    await expect(change.locator('h1')).toHaveText(name, { timeout: 20_000 })
  }

  await opened()
  await expect(button).toBeVisible()

  const undo = await undone(page, first)
  await opened()
  await expect(change.locator('.head')).toContainText(`Reverted by Revert of ${name}`, {
    timeout: 20_000,
  })
  await expect(button).toHaveCount(0)

  await undone(page, undo)
  await opened()
  await expect(button).toBeVisible({ timeout: 20_000 })
  await button.click()
  await expect(page.locator('dialog.crombolo-undo-dialog')).toContainText(`Revert ${name}?`)
})
