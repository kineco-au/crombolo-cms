/**
 * Story 459 in a real browser: an extension that owns a root. Installed by the suite's
 * setup as the CLI installs one, its root page is under Home with the line that says whose
 * it is; a change to it in a workspace merges into Shared; a visitor's write to its public
 * route is seen on a `web` node; removing it in Installed says the root and its page go to
 * the recycle bin, and the root is restored from there.
 */
import type { Page } from '@playwright/test'
import {
  EXTENSION_ROOT_CHILD,
  EXTENSION_SITE_URL,
  EXTENSION_WEB_URL,
  expect,
  goToSection,
  settle,
  signIn,
  test,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const OWNER_LINE =
  'This content belongs to the extension Shop. Any changes here are lost if the extension is reinstalled or upgraded.'

test.use({ baseURL: EXTENSION_SITE_URL })

const switchButton = (page: Page) =>
  page.locator('crombolo-workspace-switch button[aria-haspopup="menu"]')
const controlButton = (page: Page, name: string) =>
  page.locator('crombolo-workspace-controls').getByRole('button', { name, exact: true })

async function api<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(`${API}${path}`)
  expect(response.status(), path).toBe(200)
  return (await response.json()) as T
}

type TreeItems = { items: Array<{ id: string; variants: Array<{ name: string }> }> }

/** The extension's root page, under Home. */
async function shopRoot(page: Page): Promise<string> {
  const roots = await api<TreeItems>(page, '/tree/document/root?skip=0&take=10')
  const home = roots.items.find((item) => item.variants[0]?.name === 'Home') as { id: string }
  const children = await api<TreeItems>(
    page,
    `/tree/document/children?parentId=${home.id}&skip=0&take=10`,
  )
  const root = children.items.find((item) => item.variants[0]?.name === 'shop')
  expect(root, 'the root page under Home').toBeDefined()
  return root?.id as string
}

const titleOf = async (page: Page, key: string) =>
  (
    await api<{ values: Array<{ alias: string; value: unknown }> }>(page, `/document/${key}`)
  ).values.find((value) => value.alias === 'title')?.value

/** Opens a tree item's action menu and runs one action, as document-actions.browser.ts does. */
async function openAction(page: Page, itemName: string, action: string) {
  const tree = page.locator('umb-section-sidebar')
  await expect(async () => {
    await tree
      .getByRole('link', { name: itemName, exact: true })
      .filter({ visible: true })
      .last()
      .hover()
    await page
      .getByRole('button', { name: `View actions for '${itemName}'` })
      .filter({ visible: true })
      .last()
      .click({ force: true, timeout: 2_000 })
    await page
      .getByTestId(`entity-action:Umb.EntityAction.Document.${action}`)
      .filter({ visible: true })
      .click({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
}

test("an extension's root: edited in a workspace and merged, its route written on any node, removed to the bin and restored", async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    // The first-load refresh the fixtures allow, at this site's own address.
    `status of 400 (Bad Request) (${EXTENSION_SITE_URL}/crombolo/management/api/v1/security/back-office/token)`,
  )
  // Playwright waits for the suite's first site only; serve.ts boots this one and its web node after.
  test.setTimeout(180_000)
  for (const url of [`${EXTENSION_SITE_URL}/crombolo`, `${EXTENSION_WEB_URL}/`])
    await expect
      .poll(async () => (await page.request.get(url).catch(() => null))?.status() ?? 0, {
        timeout: 90_000,
        message: `${url} answers`,
      })
      .toBeGreaterThan(0)
  await signIn(page)

  // Installed lists it, its server half on.
  await page.goto('/crombolo/section/settings/dashboard/extensions/installed')
  const installed = page.locator('crombolo-bundles-installed')
  await expect(installed.locator('uui-ref-node[name="Shop"]')).toBeVisible({ timeout: 30_000 })
  await installed.locator('uui-ref-node[name="Shop"]').click()
  await expect(installed.locator('dd.status')).toContainText('Server features on')

  // Its root is under Home in the tree, and its editor says whose it is.
  const key = await shopRoot(page)
  await page.goto('/crombolo/section/content')
  await settle(page)
  const tree = page.locator('umb-section-sidebar')
  await expect(async () => {
    await tree
      .locator('umb-document-tree-item', { hasText: 'Home' })
      .first()
      .locator('#caret-button')
      .first()
      .click({ timeout: 2_000 })
    await expect(tree.getByRole('link', { name: 'shop', exact: true })).toBeVisible({
      timeout: 2_000,
    })
  }).toPass({ timeout: 15_000 })
  await tree.getByRole('link', { name: 'shop', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/document/edit/${key}`, 'i'))
  await expect(page.getByTestId('extension-owner')).toHaveText(OWNER_LINE)

  // A workspace from the switch; the root's Title changed there, not in Shared.
  await goToSection(page, 'Content')
  await settle(page)
  await controlButton(page, 'New workspace').click()
  const dialog = page.locator('dialog.crombolo-workspace-dialog')
  await dialog.locator('input[name="name"]').fill('Shop words')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(switchButton(page)).toContainText('Shop words')
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await expect(page.getByTestId('extension-owner')).toHaveText(OWNER_LINE)
  await page
    .locator('umb-property-editor-ui-text-box #input')
    .filter({ visible: true })
    .first()
    .fill('Everything we sell')
  await page.getByTestId('workspace-action:Umb.WorkspaceAction.Document.Save').click()
  await expect(page.locator('uui-toast-notification').filter({ hasText: /saved/i })).toBeVisible()
  expect(await titleOf(page, key)).not.toBe('Everything we sell')

  // Merged from the switch, Shared has it.
  await settle(page)
  await controlButton(page, 'Merge into Shared').click()
  await expect(page).toHaveURL(/content\/workspaces\?workspace=[0-9a-f-]+&view=merge/)
  const place = page.locator('crombolo-workspaces-page')
  await expect(place.locator('.merge details.item').first().locator('summary')).toContainText(
    'shop',
  )
  await place.getByRole('button', { name: 'Merge into Shared', exact: true }).click()
  await expect(page).toHaveURL(/view=merged&change=[0-9a-f-]+/, { timeout: 15_000 })
  await expect.poll(() => titleOf(page, key), { timeout: 10_000 }).toBe('Everything we sell')

  // A visitor's write to its public route here, read back from the node serving the site alone.
  const note = `from the browser ${Math.random().toString(36).slice(2, 7)}`
  const posted = await page.request.post(`${EXTENSION_SITE_URL}/shop/entries`, { data: note })
  expect(posted.status()).toBe(200)
  const read = await page.request.get(`${EXTENSION_WEB_URL}/shop/entries`)
  expect(read.status()).toBe(200)
  expect(await read.json()).toContain(note)

  // Removed in Installed: the dialog names its root and the page under it.
  await page.goto('/crombolo/section/settings/dashboard/extensions/installed')
  await installed.locator('uui-ref-node[name="Shop"]').click()
  await installed.getByRole('button', { name: 'Uninstall', exact: true }).click()
  const remove = installed.getByRole('group', { name: 'Remove it' })
  await expect(remove.getByTestId('remove-root')).toHaveText(
    'Its root, shop (/shop), and the page under it, go to the recycle bin.',
  )
  await remove.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(installed.locator('uui-ref-node[name="Shop"]')).toHaveCount(0, { timeout: 15_000 })
  await expect
    .poll(async () => (await api<{ isTrashed: boolean }>(page, `/document/${key}`)).isTrashed)
    .toBe(true)

  // Restored from the recycle bin, it is back under Home with its page.
  await page.goto('/crombolo/section/content')
  await settle(page)
  await page
    .locator('uui-menu-item[label="Recycle Bin"] #caret-button')
    .filter({ visible: true })
    .first()
    .click()
  await openAction(page, 'shop', 'RecycleBin.Restore')
  await page
    .locator('uui-modal-sidebar, uui-modal-dialog')
    .last()
    .getByRole('button', { name: 'Restore' })
    .click()
  await expect
    .poll(async () => (await api<{ isTrashed: boolean }>(page, `/document/${key}`)).isTrashed)
    .toBe(false)
  expect(await shopRoot(page)).toBe(key)
  const under = await api<TreeItems>(page, `/tree/document/children?parentId=${key}&skip=0&take=10`)
  expect(under.items.map((item) => item.variants[0]?.name)).toEqual([EXTENSION_ROOT_CHILD])
  await page.reload()
  await settle(page)
  await expect(async () => {
    await tree
      .locator('umb-document-tree-item', { hasText: 'Home' })
      .first()
      .locator('#caret-button')
      .first()
      .click({ timeout: 2_000 })
    await expect(tree.getByRole('link', { name: 'shop', exact: true })).toBeVisible({
      timeout: 2_000,
    })
  }).toPass({ timeout: 15_000 })
})
