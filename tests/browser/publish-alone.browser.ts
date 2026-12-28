/**
 * Story 993: somebody who may publish and not save is offered *Publish*, and not *Save and
 * publish*, on a page and on a Library item, and it puts live what was last saved.
 */
import type { Browser, Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'
const UMBRACO = (name: string) => `workspace-action:Umb.WorkspaceAction.${name}.SaveAndPublish`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

const made = async (page: Page, path: string, data: unknown) => {
  const answer = await page.request.post(`${API}/${path}`, { data })
  expect(answer.status(), await answer.text()).toBe(201)
  return answer.headers()['umb-generated-resource'] as string
}

/** Somebody whose group is the administrators' without Create or Update, signed in on their own. */
async function publisher(browser: Browser, page: Page): Promise<Page> {
  const { items } = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<Record<string, unknown> & { alias: string; fallbackPermissions: string[] }>
  }
  const admins = items.find((g) => g.alias === 'admin')
  const name = unique('Publishers')
  const group = await made(page, 'user-group', {
    ...admins,
    id: undefined,
    name,
    alias: name.replace(/\W/g, '').toLowerCase(),
    fallbackPermissions: admins?.fallbackPermissions.filter(
      (verb) => !/^Umb\.(Document|Element)\.(Create|Update)$/.test(verb),
    ),
  })
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const user = await made(page, 'user', {
    kind: 'Default',
    email,
    userName: email,
    name: unique('Priya'),
    userGroupIds: [{ id: group }],
  })
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${user}/reset-password`)
  ).json()) as { resetPassword: string }
  const other = await (await browser.newContext()).newPage()
  await signIn(other, { login: email, password: resetPassword })
  return other
}

test('Publish stands in for Save and publish, on a page and on a Library item', async ({
  page,
  browser,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const key = await made(page, 'document', {
    documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Saved by Ada' }],
    variants: [{ culture: null, segment: null, name: unique('Harbour hours') }],
  })
  const item = await made(page, 'element', {
    documentType: { id: QUOTE },
    parent: null,
    values: [{ alias: 'body', culture: null, segment: null, value: 'Well said' }],
    variants: [{ culture: null, segment: null, name: unique('A quote') }],
  })
  const state = async (path: string) =>
    (
      (await (await page.request.get(`${API}/${path}`)).json()) as {
        variants: Array<{ state: string }>
      }
    ).variants[0]?.state

  const priya = await publisher(browser, page)
  for (const [name, address, path] of [
    ['Document', `section/content/workspace/document/edit/${key}`, `document/${key}`],
    ['Element', `section/library/workspace/element/edit/${item}`, `element/${item}`],
  ] as const) {
    await priya.goto(`/crombolo/${address}`)
    await settle(priya)
    const publish = priya.getByTestId(
      `workspace-action:Crombolo.WorkspaceAction.${name}.PublishAlone`,
    )
    await expect(publish).toBeVisible({ timeout: 30_000 })
    await expect(priya.getByTestId(UMBRACO(name))).toHaveCount(0)
    await publish.click()
    const dialog = priya.locator('umb-modal-container, uui-modal-dialog, uui-modal-sidebar').last()
    await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect.poll(() => state(path), { timeout: 30_000 }).toBe('Published')
  }

  // Whoever may save keeps Umbraco's own.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await expect(page.getByTestId(UMBRACO('Document'))).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByTestId('workspace-action:Crombolo.WorkspaceAction.Document.PublishAlone'),
  ).toHaveCount(0)
  await priya.context().close()
})
