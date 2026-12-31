/**
 * Story 1138: someone who may not publish a workspace asks for it with *Request to publish*. It is
 * requested until it is withdrawn, sent back or published; whoever was told has it in their Inbox.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  modalButton,
  scheduling,
  settle,
  signIn,
  test,
  workspaceControl,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

/** Someone in the built-in group with this alias. */
async function someoneIn(page: Page, alias: string, name: string) {
  const { items } = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<{ id: string; alias: string }>
  }
  const group = items.find((g) => g.alias === alias) as { id: string }
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const created = await page.request.post(`${API}/user`, {
    data: { kind: 'Default', email, userName: email, name, userGroupIds: [group] },
  })
  expect(created.status(), await created.text()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${key}/reset-password`)
  ).json()) as { resetPassword: string }
  return { login: email, password: resetPassword }
}

/** A workspace with a page made in it. */
async function withPage(page: Page, name: string): Promise<string> {
  const opened = await page.request.post(WORKSPACES, { data: { name } })
  expect(opened.status()).toBe(201)
  const { key } = (await opened.json()) as { key: string }
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    headers: { 'crombolo-workspace': key },
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Spring' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  return key
}

const SHOTS = process.env.CROMBOLO_BROWSER_SHOTS

test('a workspace is requested, withdrawn, sent back and published', async ({
  page,
  browser,
  diagnostics,
}) => {
  test.setTimeout(240_000)
  const shot = async (who: Page, name: string) => {
    if (SHOTS) await who.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
  }
  // The Inbox asks for the forms of whoever may not read their entries, too.
  diagnostics.allowed.push('/crombolo/crombolo/api/form-entries')
  await signIn(page)
  const people = {
    maya: await someoneIn(page, 'writer', unique('Maya')),
    sam: await someoneIn(page, 'editor', unique('Sam')),
  }
  const as = async (who: { login: string; password: string }) => {
    const other = await (await browser.newContext()).newPage()
    diagnostics.attach(other)
    await signIn(other, who)
    return other
  }
  const maya = await as(people.maya)
  const NAME = unique('Spring campaign')
  const workspace = await withPage(maya, NAME)
  const address = `/crombolo/section/content/workspaces?workspace=${workspace}`
  const notifications = (who: Page) => who.getByRole('region', { name: 'Notifications' })

  // The button beside the workspace's name, for a tab in it, leads to where it is asked for.
  await maya.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    { key: workspace, name: NAME },
  )
  await maya.goto('/crombolo/section/content/changes')
  await settle(maya)
  await workspaceControl(maya, 'Request to publish').click()
  await expect(maya).toHaveURL(new RegExp(`workspace=${workspace}`))
  const asking = notifications(maya)
  await expect(asking.getByRole('checkbox', { name: 'Editors' })).toBeChecked({ timeout: 30_000 })
  await expect(scheduling(maya).getByRole('button', { name: /^Publish/ })).toHaveCount(0)
  const request = asking.getByRole('button', { name: 'Request to publish' })
  const ticks = asking.getByRole('checkbox')
  for (const tick of await ticks.all()) await tick.uncheck()
  await expect(request).toBeDisabled()
  await asking.getByRole('checkbox', { name: 'Editors' }).check()
  await asking.getByRole('textbox', { name: 'Note' }).fill('Ready for launch')
  await shot(maya, '13-ask')
  await request.click()
  await expect(asking).toContainText('Ready for launch')
  await expect(asking.getByRole('button', { name: 'Withdraw' })).toBeVisible()
  await expect(maya.getByText('Requested', { exact: true }).first()).toBeVisible()
  for (const name of ['Delete', 'Undo change'])
    await expect(maya.getByRole('button', { name, exact: true })).toHaveCount(0)
  await shot(maya, '14-requested')

  await asking.getByRole('button', { name: 'Withdraw' }).click()
  await modalButton(maya, 'Withdraw').click({ timeout: 10_000 })
  // Those left out last time are left out still.
  await expect(asking.getByRole('checkbox', { name: 'Editors' })).toBeChecked()
  await expect(asking.getByRole('checkbox', { name: 'Administrators' })).not.toBeChecked()
  await asking.getByRole('textbox', { name: 'Note' }).fill('Please look')
  await asking.getByRole('button', { name: 'Request to publish' }).click()
  await expect(asking.getByRole('button', { name: 'Withdraw' })).toBeVisible()

  const sam = await as(people.sam)
  const fromInbox = async () => {
    await sam.goto('/crombolo/section/inbox/view/items')
    await settle(sam)
    const item = sam.getByRole('button', { name: new RegExp(NAME) }).first()
    await expect(item).toBeVisible({ timeout: 30_000 })
    await shot(sam, '15-inbox')
    await item.click()
    const open = sam.getByRole('button', { name: 'Open', exact: true })
    await expect(open).toBeVisible()
    await shot(sam, '15-inbox-item')
    await open.click()
    await expect(sam.getByRole('region', { name: 'Request to publish' })).toContainText(
      'Please look',
      { timeout: 30_000 },
    )
  }
  await fromInbox()
  const deciding = scheduling(sam)
  await expect(deciding.getByRole('button', { name: 'Publish', exact: true })).toBeVisible()
  await expect(sam.getByText('Back to Inbox')).toBeVisible()
  await deciding.getByRole('textbox', { name: 'Note' }).fill('Wrong price')
  await shot(sam, '16-decide')
  await deciding.getByRole('button', { name: 'Send back' }).click()
  await expect(sam).toHaveURL(/section\/inbox/)

  await maya.goto('/crombolo/section/inbox/view/items')
  await settle(maya)
  const told = maya.getByRole('button', { name: new RegExp(NAME) }).first()
  await expect(told).toBeVisible({ timeout: 30_000 })
  await told.click()
  await expect(maya.getByText('Wrong price').first()).toBeVisible()
  await shot(maya, 'sent-back')
  await maya.goto(address)
  await settle(maya)
  await asking.getByRole('textbox', { name: 'Note' }).fill('Please look')
  await asking.getByRole('button', { name: 'Request to publish' }).click()
  await expect(asking.getByRole('button', { name: 'Withdraw' })).toBeVisible()

  await fromInbox()
  await deciding.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect
    .poll(async () => {
      const { items } = (await (await page.request.get(WORKSPACES)).json()) as {
        items: Array<{ key: string; state: string }>
      }
      return items.find((w) => w.key === workspace)?.state !== 'open'
    })
    .toBe(true)
  for (const who of [maya, sam]) await who.context().close()
})
