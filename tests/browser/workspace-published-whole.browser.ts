/**
 * Story 793: a page's bar in a workspace holds *Save* as its one main button, with *Unpublish*
 * or *Bring back* in a menu, and nothing to publish the page alone; publishing the workspace
 * says what goes live, comes down and stays down, before and after.
 */
import type { Page } from '@playwright/test'
import {
  confirmPublish,
  expect,
  publishDialog,
  saveInWorkspace,
  settle,
  signIn,
  test,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

async function pageNamed(page: Page, name: string, live = true): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const typeId = types.items.find((t) => t.name === 'Home Page')?.id as string
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: typeId },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  if (live)
    expect(
      (
        await page.request.put(`${API}/document/${key}/publish`, {
          data: { publishSchedules: [{ culture: null }] },
        })
      ).status(),
    ).toBeLessThan(300)
  return key
}

const bar = (page: Page) => page.locator('umb-workspace-footer')
const more = (page: Page) => bar(page).getByRole('button', { name: 'More', exact: true })
const choice = (page: Page, name: string) => bar(page).getByRole('menuitem', { name })
const edit = async (page: Page, key: string) => {
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await expect(saveInWorkspace(page)).toBeVisible({ timeout: 30_000 })
}

test('a page is taken down and brought back from its bar, and the workspace says what it publishes', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    // Asked of a page just taken down, and of one only the workspace has.
    '/published',
    '/api/comments?page=',
  )
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const about = await pageNamed(page, `About ${word}`)
  const old = await pageNamed(page, `Old ${word}`, false)
  const name = `Spring ${word}`
  const opened = await page.request.post(WORKSPACES, { data: { name } })
  const { key } = (await opened.json()) as { key: string }
  const made = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': key },
    data: {
      documentType: (
        (await (await page.request.get(`${API}/document/${about}`)).json()) as {
          documentType: { id: string }
        }
      ).documentType,
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Offers' }],
      variants: [{ culture: null, segment: null, name: `Offers ${word}` }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const offers = made.headers()['umb-generated-resource'] as string
  await page.evaluate(
    ([key, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name })),
    [key, name],
  )

  await edit(page, about)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })
  await expect(bar(page).getByRole('button', { name: /publish/i })).toHaveCount(0)
  await more(page).click()
  // Story 788: the workspace has a time, never a page in it.
  await expect(choice(page, 'Schedule publish')).toHaveCount(0)
  await choice(page, 'Unpublish').click()
  await page
    .locator('umb-content-unpublish-modal')
    .getByRole('button', { name: 'Unpublish', exact: true })
    .click()
  const line = page.locator('crombolo-live-line')
  await expect(line).toContainText(`Comes down when ${name} is published`, { timeout: 20_000 })
  await expect(line).not.toContainText('Not live')

  await edit(page, old)
  await expect(line).toContainText('Not live')
  await more(page).click()
  await choice(page, 'Bring back').click()
  await expect(line).toContainText(`Goes live when ${name} is published`, { timeout: 20_000 })

  await edit(page, offers)
  await expect(more(page)).toHaveCount(0)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${key}&view=publish`)
  await settle(page)
  // Main's own draft of the page never published is asked about (story 782).
  await page.locator('crombolo-workspaces-page').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Publish', exact: true }).last().click()
  const asked = publishDialog(page)
  await expect(asked).toContainText(`2 pages go live · About ${word} comes down`)
  await confirmPublish(page, `Publish ${name}?`)
  const summary = page.locator('crombolo-workspaces-page .summary')
  await expect(summary.locator('.merged-badge')).toHaveText('Published', { timeout: 20_000 })
  await expect(summary.locator('summary', { hasText: 'Live' })).toContainText(`Offers ${word}`)
  await expect(summary.locator('summary', { hasText: 'Taken down' })).toContainText(`About ${word}`)
})
