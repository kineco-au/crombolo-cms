/**
 * Story 553: back-office code reads and chooses the person's workspace. The browser site's
 * Tasks section follows the workspace itself (`serve.ts`): it reads it, chooses one by key and
 * hears each switch, left open as it does. Observations does not, so a switch opens it again.
 * The switch moves the strip and later requests with no reload, and an editor with unsaved
 * changes asks first.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  inMain,
  settle,
  signIn,
  test,
  workInWorkspace,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'

async function openWorkspace(page: Page, name: string): Promise<string> {
  const made = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(made.ok()).toBe(true)
  return ((await made.json()) as { key: string }).key
}

/** Marks the page, so a reload shows as the mark gone. */
const mark = (page: Page) =>
  page.evaluate(() => {
    ;(window as unknown as { kept: boolean }).kept = true
  })
const stillKept = (page: Page) =>
  page.evaluate(() => (window as unknown as { kept?: boolean }).kept === true)

/** Counts `crombolo:workspace-chosen` from here on. */
const countChosen = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { chosen: unknown[] }
    w.chosen = []
    window.addEventListener('crombolo:workspace-chosen', (event) =>
      w.chosen.push((event as CustomEvent).detail),
    )
  })
const chosen = (page: Page) =>
  page.evaluate(() => (window as unknown as { chosen: unknown[] }).chosen)

test('a section that follows the workspace reads it, chooses one and hears the switch, left open', async ({
  page,
}) => {
  await signIn(page)
  const name = `Tasks ${Math.random().toString(36).slice(2, 7)}`
  const key = await openWorkspace(page, name)
  await page.goto('/crombolo/section/tasks')
  await settle(page)
  const screen = page.locator('site-tasks')
  await expect(screen.locator('[data-mark="in"]')).toHaveText('In Main')
  await expect(screen.locator('[data-mark="followed"]')).toHaveText('Followed 0')
  await mark(page)

  await screen.getByLabel('Workspace key').fill(key)
  await screen.getByRole('button', { name: 'Choose' }).click()
  await expect(screen.locator('[data-mark="said"]')).toHaveText(`Chose ${name}`)
  // Left open: the same element heard it, and reads the new workspace.
  await expect(screen.locator('[data-mark="followed"]')).toHaveText('Followed 1')
  await expect(screen.locator('[data-mark="in"]')).toHaveText(`In ${name}`)
  expect(await stillKept(page)).toBe(true)

  // One the person may not use is refused in the switch's words.
  await screen.getByLabel('Workspace key').fill('no-such-workspace')
  await screen.getByRole('button', { name: 'Choose' }).click()
  await expect(screen.locator('[data-mark="said"]')).toHaveText('No open workspace has that key.')
  await expect(screen.locator('[data-mark="followed"]')).toHaveText('Followed 1')

  await screen.getByLabel('Workspace key').fill('main')
  await screen.getByRole('button', { name: 'Choose' }).click()
  await expect(screen.locator('[data-mark="in"]')).toHaveText('In Main')
  await expect(screen.locator('[data-mark="followed"]')).toHaveText('Followed 2')
})

test('choosing in the switch moves the strip and later requests without a reload, and opens the section again', async ({
  page,
}) => {
  await signIn(page)
  const name = `Switch ${Math.random().toString(36).slice(2, 7)}`
  const key = await openWorkspace(page, name)

  // A section that does not follow the workspace is opened again: its screen's state goes.
  await page.goto('/crombolo/section/observations')
  await settle(page)
  const reviewed = page.getByRole('button', { name: /^Reviewed/ })
  await reviewed.click()
  await expect(reviewed).toHaveText('Reviewed 1')
  await mark(page)
  await countChosen(page)
  const said = await page.evaluate(
    (k) =>
      new Promise<unknown>((resolve, reject) => {
        const asked = new CustomEvent('crombolo:choose-workspace', {
          cancelable: true,
          detail: { key: k, resolve, reject },
        })
        if (window.dispatchEvent(asked)) reject(new Error('nobody took it'))
      }),
    key,
  )
  expect(said).toEqual({ key, name })
  await expect(page).toHaveURL(/section\/observations$/)
  await expect(page.getByRole('button', { name: /^Reviewed/ })).toHaveText('Reviewed 0')
  expect(await chosen(page)).toEqual([{ key, name }])
  expect(await stillKept(page)).toBe(true)

  // The switch at the head of Content says so, and back to Main from it.
  await page.goto('/crombolo/section/content')
  await settle(page)
  await expect(workspaceSwitch(page)).toContainText(name)
  await mark(page)
  await countChosen(page)
  const sent = page.waitForRequest(
    (request) =>
      request.url().includes('/management/api/') && !request.headers()['crombolo-workspace'],
  )
  await workspaceSwitch(page).click()
  await page
    .locator('crombolo-workspace-switch')
    .getByRole('menuitem', { name: 'Main', exact: true })
    .click()
  await expect(workspaceSwitch(page)).toContainText('Main')
  expect(await chosen(page)).toEqual([{ key: 'main', name: 'Main' }])
  await sent
  expect(await stillKept(page)).toBe(true)
})

test('an editor with unsaved changes asks before switching; staying leaves everything as it was', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  await signIn(page)
  const name = `Stay ${Math.random().toString(36).slice(2, 7)}`
  await openWorkspace(page, name)
  const here = await workInWorkspace(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const made = await inMain(page, (headers) =>
    page.request.post(`${API}/document`, {
      headers,
      data: {
        documentType: { id: type.id },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
        variants: [{ culture: null, segment: null, name: 'Unsaved here' }],
      },
    }),
  )
  const page_ = made.headers()['umb-generated-resource'] as string
  await page.goto(`/crombolo/section/content/workspace/document/edit/${page_}`)
  await settle(page)
  const nameInput = page.locator('#name-input input')
  await nameInput.fill('Changed, not saved')
  await mark(page)
  await countChosen(page)

  await workspaceSwitch(page).click()
  await page.locator('crombolo-workspace-switch').getByRole('menuitem', { name }).click()
  const prompt = page.locator('umb-discard-changes-modal')
  await expect(prompt).toBeVisible()
  await prompt.locator('uui-button#cancel').click()
  await expect(prompt).toHaveCount(0)
  await expect(workspaceSwitch(page)).toContainText(here.name)
  await expect(nameInput).toHaveValue('Changed, not saved')
  expect(await chosen(page)).toEqual([])

  // Discarding switches, at the same address, the editor read again.
  await workspaceSwitch(page).click()
  await page.locator('crombolo-workspace-switch').getByRole('menuitem', { name }).click()
  await page.locator('umb-discard-changes-modal uui-button#confirm').click()
  await expect(workspaceSwitch(page)).toContainText(name)
  await expect(page).toHaveURL(new RegExp(`workspace/document/edit/${page_}`))
  await expect(page.locator('#name-input input')).toHaveValue('Unsaved here')
  expect(await chosen(page)).toHaveLength(1)
  expect(await stillKept(page)).toBe(true)
})
