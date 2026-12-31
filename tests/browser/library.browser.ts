/**
 * The Library section (Elements), against the real backoffice.
 *
 * The regression this guards: Create offering nothing but Folder. That is correct
 * when a site has no element type, and wrong the moment it has one — Umbraco offers
 * a type there only when it is an element type allowed in the Library, which
 * `apps/site`'s `quote.type.ts` is.
 */
import {
  BLOCK_ONLY_ELEMENT_TYPE,
  expect,
  expectSavedIn,
  goOnInNewWorkspace,
  publishWorkspace,
  signIn,
  test,
  workInMain,
  workspaceSwitch,
} from './fixtures.ts'

test('Create offers the site element types, not just Folder, and one is made in a workspace and published', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/library')

  const dialog = page.locator('umb-element-create-options-modal')
  await expect(async () => {
    await page
      .getByRole('button', { name: /Create item for Elements/i })
      .click({ force: true, timeout: 2_000 })
    await expect(dialog).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
  await expect(dialog.locator('uui-loader')).toHaveCount(0, { timeout: 5_000 })

  // Folder is always there; Quote is there because the site declares an element
  // type flagged for the library.
  await expect(dialog).toContainText('Folder')
  await expect(dialog).toContainText('Quote')
  // A form is shown by an element that picks it (story 751), and is no type of its own.
  await expect(dialog).toContainText('Form block')
  await expect(dialog).not.toContainText('Write to the cove')

  // The option's own element, not the button inside it: the wrapper intercepts
  // pointer events, which is why the content suite clicks it the same way.
  await dialog.locator('uui-ref-node-document-type').filter({ hasText: 'Quote' }).click()
  // Main asks where it is to be made.
  const workspace = await goOnInNewWorkspace(page)
  await expect(page.locator('#name-input input')).toBeVisible({ timeout: 30_000 })

  const NAME = `Quote ${Math.random().toString(36).slice(2, 7)}`
  const name = page.locator('#name-input input')
  const body = page.locator('umb-property-editor-ui-text-box input').first()
  // A new item's workspace focuses its name field as it opens. Typed into at
  // that moment, the body's text lands in the name instead — and the publish is
  // then refused for an empty body. So both are typed until both hold.
  await expect(async () => {
    await name.fill(NAME)
    await body.fill('Measure twice')
    await expect(name).toHaveValue(NAME, { timeout: 500 })
    await expect(body).toHaveValue('Measure twice', { timeout: 500 })
  }).toPass({ timeout: 10_000 })
  await page
    .getByTestId('workspace-action:Crombolo.WorkspaceAction.Element.SaveInWorkspace')
    .click()
  await expectSavedIn(page, workspace.name)

  // Published, it lands in Main's Library tree, which is the thing that was empty before.
  await publishWorkspace(page, workspace)
  await workInMain(page)
  await page.reload()
  await expect(page.locator('umb-menu-item-tree-default').filter({ hasText: NAME })).toBeVisible()
})

test('in a workspace Create offers no Folder, which Main alone takes (story 906)', async ({
  page,
}) => {
  await signIn(page)
  const workspaces = '/crombolo/crombolo/api/workspaces'
  const opened = await page.request.post(workspaces, { data: { name: 'Library shelves' } })
  expect(opened.status()).toBe(201)
  const { key } = (await opened.json()) as { key: string }
  try {
    await page.goto('/crombolo/section/content/library')
    await workspaceSwitch(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: /Library shelves/ })
      .click()
    await expect(workspaceSwitch(page)).toContainText('Library shelves', { timeout: 30_000 })
    const dialog = page.locator('umb-element-create-options-modal')
    await expect(async () => {
      await page
        .getByRole('button', { name: /Create item for Elements/i })
        .click({ force: true, timeout: 2_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 15_000 })
    await expect(dialog).toContainText('Quote')
    await expect(dialog).not.toContainText('Folder')
  } finally {
    await page.request.delete(`${workspaces}/${key}`)
  }
})

test('the workspace hints that an element type is not in the Library until that flag is on', async ({
  page,
}) => {
  await signIn(page)
  const hint = page.locator('crombolo-element-type-hint')
  const workspace = (key: string) =>
    page.goto(`/crombolo/section/content/structure/workspace/document-type/edit/${key}`)

  // An element type with no library flag — the case that sends someone looking
  // in the Library and finding nothing. The suite's own type (`serve.ts`), so a
  // toggle flipped in the dev site cannot change what this tests.
  await workspace(BLOCK_ONLY_ELEMENT_TYPE)
  await expect(hint.getByText(/Not in the Library/)).toBeVisible()

  // `quote.type.ts` is allowed in the Library, so it says nothing.
  await workspace('3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3')
  await expect(hint.getByText(/Not in the Library/)).toHaveCount(0)

  // …and neither does an ordinary content type, which the hint must never nag.
  await workspace('bf568bcf-9e04-4ef2-ba37-e582717178e3')
  await expect(page.locator('umb-workspace-editor')).toBeVisible()
  await expect(hint.getByText(/Not in the Library/)).toHaveCount(0)
})
