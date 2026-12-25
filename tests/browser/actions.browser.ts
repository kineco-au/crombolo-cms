/**
 * Story 645: server actions in Components. The Actions row lists the site's modules with
 * their count; a module opens in the code editor with its actions beside it, saved in Main.
 * Story 713: the row itself opens the list, and makes the first action of a site with none.
 * Story 722: in a workspace the same module is changed and saved there, and Main keeps its own;
 * the tree marks it, and its menu undoes it. Story 723: its merge lists the changed action first,
 * under Actions, and writes it to Main.
 */
import type { Page } from '@playwright/test'
import {
  confirmPublish,
  expect,
  settle,
  signIn,
  test,
  treeRow,
  workspaceControl,
  workspaceSwitch,
} from './fixtures.ts'

const MODULE = '/crombolo/section/content/structure/actions?module=notes.ts'

test('the Actions row lists the modules, and one opens with its actions, saved in Main', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  await settle(page)
  const row = page.locator(treeRow('Actions')).first()
  await expect(row).toBeVisible({ timeout: 20_000 })
  await expect(row).toHaveAttribute('label', /^Actions \d+$/)
  await row.locator('#caret-button').first().click()
  const module = page.locator('uui-menu-item[label="notes.ts"]')
  await expect(module).toBeVisible()
  await module.locator('a').first().click()
  await expect(page).toHaveURL(/structure\/actions\?module=notes\.ts/)

  const screen = page.locator('crombolo-action-module')
  await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'notes.ts')
  await expect(screen.getByText('2 actions')).toBeVisible()
  await expect(screen.getByRole('complementary', { name: 'Actions' })).toBeVisible()
  const panel = screen.locator('[slot="panel"]')
  await expect(panel).toContainText('notes.save')
  await expect(panel).toContainText('notes.remove')
  await expect(screen.getByRole('status')).toHaveCount(0)
  await expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('a save whose connection drops can be made again (story 815)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Failed to fetch', 'ERR_CONNECTION_FAILED')
  await signIn(page)
  await page.goto(MODULE)
  await settle(page)
  const screen = page.locator('crombolo-action-module')
  const save = screen.getByRole('button', { name: 'Save' })
  await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'notes.ts')
  const editor = screen.locator('umb-code-editor')
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  await editor.evaluate((element) => {
    const code = element as unknown as {
      editor: { monacoEditor: { getModel(): { setValue(text: string): void; getValue(): string } } }
    }
    const model = code.editor.monacoEditor.getModel()
    model.setValue(`${model.getValue()}\nexport function kept() {\n  return null\n}\n`)
  })
  await expect(screen.getByText('3 actions')).toBeVisible()
  const saves = (url: URL) => url.pathname.startsWith(FILES)
  let dropped = 0
  await page.route(saves, (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    dropped++
    return route.abort('connectionfailed')
  })
  await save.click()
  await expect.poll(() => dropped).toBe(1)
  await expect(save).toBeEnabled()
  await expect(screen.locator('[slot="panel"]')).toContainText('notes.kept')
  await page.unroute(saves)
  // Answered here, so the suite's own module is left as it is.
  let made = 0
  await page.route(saves, (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    made++
    return route.fulfill({ status: 200, body: '' })
  })
  await save.click()
  await expect.poll(() => made).toBe(1)
})

test('clicking the Actions row selects it and opens the actions', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/content/structure')
  await settle(page)
  const row = page.locator('crombolo-actions-tree').locator(treeRow('Actions')).first()
  await expect(row).toBeVisible({ timeout: 20_000 })
  await expect(row).not.toHaveAttribute('active')
  await row.getByText('Actions', { exact: true }).first().click()
  await expect(page).toHaveURL(/structure\/actions$/)
  await expect(row).toHaveAttribute('active')

  const screen = page.locator('crombolo-actions-overview')
  await expect(screen.getByRole('button', { name: 'New action' })).toBeVisible()
  await screen.getByRole('link', { name: 'notes.save' }).click()
  await expect(page).toHaveURL(/structure\/actions\?module=notes\.ts/)
  await expect(row).not.toHaveAttribute('active')
})

/** The site's modules as the back office lists them. */
async function modulesOf(page: Page): Promise<string[]> {
  const answer = await page.request.get('/crombolo/crombolo/api/actions')
  const { modules } = (await answer.json()) as { modules: Array<{ path: string }> }
  return modules.map((m) => m.path)
}

const FILES = '/crombolo/management/api/v1/partial-view'

test('with no actions, the first is made from the row, renamed and deleted there', async ({
  page,
}) => {
  await signIn(page)
  // The suite's site has one: taken away for this test, and put back after it.
  const at = `${FILES}/${encodeURIComponent('/actions/notes.ts')}`
  const read = await page.request.get('/crombolo/crombolo/api/actions?module=notes.ts')
  const { content } = (await read.json()) as { content: string }
  expect((await page.request.delete(at)).status()).toBe(200)
  try {
    expect(await modulesOf(page)).toEqual([])
    await page.goto('/crombolo/section/content/structure/actions')
    await settle(page)
    await expect(
      page.locator('crombolo-actions-overview').getByText('There are no actions yet.'),
    ).toBeVisible({ timeout: 20_000 })

    const tree = page.locator('crombolo-actions-tree')
    const row = tree.locator(treeRow('Actions')).first()
    await row.locator('#menu-item').first().hover()
    await expect(tree.getByRole('button', { name: 'New action' }).first()).toBeVisible()
    await tree.getByRole('button', { name: 'Actions for Actions' }).click()
    await tree.locator('uui-menu-item[label="New action"]').filter({ visible: true }).click()

    const screen = page.locator('crombolo-action-module')
    await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'A new action')
    await expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(await modulesOf(page)).toEqual([])
    await screen.getByLabel('Name', { exact: true }).fill('contact')
    await screen.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(/structure\/actions\?module=contact\.ts/)
    await expect(screen.locator('[slot="panel"]')).toContainText('contact.send')
    await expect(row).toHaveAttribute('label', 'Actions 1')

    const made = tree.locator('uui-menu-item[label="contact.ts"]')
    await made.locator('#menu-item').first().hover()
    await tree.getByRole('button', { name: 'Actions for contact.ts' }).click()
    await tree.locator('uui-menu-item[label="Rename…"]').filter({ visible: true }).click()
    await tree.getByLabel('Name', { exact: true }).fill('enquiry')
    await tree.getByRole('button', { name: 'Rename', exact: true }).click()
    await expect(page).toHaveURL(/structure\/actions\?module=enquiry\.ts/)
    await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'enquiry.ts')

    const renamed = tree.locator('uui-menu-item[label="enquiry.ts"]')
    await renamed.locator('#menu-item').first().hover()
    await tree.getByRole('button', { name: 'Actions for enquiry.ts' }).click()
    await tree.locator('uui-menu-item[label="Delete"]').filter({ visible: true }).click()
    await page.locator('umb-confirm-modal').getByRole('button', { name: 'Delete' }).click()
    await expect(page).toHaveURL(/structure\/actions$/)
    await expect(row).toHaveAttribute('label', 'Actions 0')
  } finally {
    for (const path of await modulesOf(page))
      await page.request.delete(`${FILES}/${encodeURIComponent(`/actions/${path}`)}`)
    const back = await page.request.post(FILES, {
      data: { name: 'notes.ts', parent: { path: '/actions' }, content },
    })
    expect(back.status()).toBe(201)
  }
})

test('in a workspace, a module is changed and saved there, and Main keeps its own', async ({
  page,
}) => {
  await signIn(page)
  const name = `Actions ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(made.status(), await made.text()).toBeLessThan(300)
  const { key } = (await made.json()) as { key: string }
  const read = async (workspace?: string) => {
    const answer = await page.request.get('/crombolo/crombolo/api/actions?module=notes.ts', {
      headers: workspace ? { 'crombolo-workspace': workspace } : {},
    })
    return ((await answer.json()) as { content: string }).content
  }
  const mains = await read()
  await page.evaluate(
    ([key, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name })),
    [key, name],
  )
  await page.goto(MODULE)
  await settle(page)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })

  const tree = page.locator('crombolo-actions-tree')
  const row = tree.locator(treeRow('Actions')).first()
  await row.locator('#menu-item').first().hover()
  await expect(tree.getByRole('button', { name: 'New action' }).first()).toBeVisible()

  const screen = page.locator('crombolo-action-module')
  await expect(screen.getByRole('status')).toHaveCount(0)
  await expect(screen.getByText('2 actions')).toBeVisible()
  const editor = screen.locator('umb-code-editor')
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  const changed = `${mains}\nexport function archive() {\n  return null\n}\n`
  await editor.evaluate((element, text) => {
    const code = element as unknown as {
      editor: { monacoEditor: { getModel(): { setValue(text: string): void } } }
    }
    code.editor.monacoEditor.getModel().setValue(text)
  }, changed)
  // The panel follows the code before it is saved (story 759).
  await expect(screen.getByText('3 actions')).toBeVisible()
  await expect(screen.locator('[slot="panel"]')).toContainText('notes.archive')
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => read(key)).toBe(changed)
  await expect(screen.getByText('3 actions')).toBeVisible()
  await expect(screen.locator('[slot="panel"]')).toContainText('notes.archive')
  expect(await read()).toBe(mains)

  // The tree marks the changed module, and the folder row above it, as every tree does.
  const module = tree.locator('uui-menu-item[label="notes.ts"]')
  const mark = module.locator('crombolo-item-marks')
  await expect(mark).toBeVisible()
  await expect(mark).toHaveAttribute('title', `Changed in ${name}`)
  await expect(row.locator('crombolo-item-marks').first()).toHaveAttribute(
    'title',
    `Something below it is changed in ${name}`,
  )

  // Its menu undoes the change, once asked.
  await module.locator('#menu-item').first().hover()
  await tree.getByRole('button', { name: 'Actions for notes.ts' }).click()
  await tree.locator('uui-menu-item[label="Undo change"]').click()
  const asked = page.locator('umb-confirm-modal')
  await expect(asked.locator('uui-dialog-layout h3')).toContainText('Undo the changes to')
  await asked.locator('#confirm').click()
  await expect(mark).toBeHidden()
  expect(await read(key)).toBe(mains)
})

test('a workspace’s changed action is listed first in its merge, and merged into Main (story 723)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  await signIn(page)
  const name = `Merge actions ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(made.status(), await made.text()).toBeLessThan(300)
  const { key } = (await made.json()) as { key: string }
  const at = `${FILES}/${encodeURIComponent('/actions/notes.ts')}`
  const read = async () => {
    const answer = await page.request.get('/crombolo/crombolo/api/actions?module=notes.ts')
    return ((await answer.json()) as { content: string }).content
  }
  const mains = await read()
  const changed = `${mains}\nexport function archive() {\n  return null\n}\n`
  const saved = await page.request.put(at, {
    headers: { 'crombolo-workspace': key },
    data: { content: changed },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    await page.evaluate(
      ([key, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name })),
      [key, name],
    )
    // A workspace of actions alone has something to merge: its page and the bar both offer it.
    await page.goto(`/crombolo/section/content/workspaces?workspace=${key}`)
    await settle(page)
    await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })
    const place = page.locator('crombolo-workspaces-page')
    await expect(place.getByRole('button', { name: 'Publish', exact: true })).toBeEnabled({
      timeout: 20_000,
    })
    await expect(workspaceControl(page, 'Publish')).toBeEnabled({ timeout: 20_000 })
    await workspaceControl(page, 'Publish').click()
    await expect(page).toHaveURL(/view=publish/)

    const merging = page.locator('crombolo-workspaces-page .merge')
    const actions = merging.locator('.field.actions')
    await expect(actions.locator('h3')).toHaveText('Actions')
    await expect(actions).toContainText('Anyone can send to these from the site.')
    await expect(actions.locator('li', { hasText: 'notes.archive' })).toContainText('Changed')
    // Its actions are all it holds: listed first, with no empty heading and no "0 pages".
    expect(await merging.locator('.field.wide h3').allTextContents()).toEqual(['Actions'])
    await expect(merging.locator('.chip')).toHaveCount(0)
    await expect(merging).not.toContainText('is not published')

    await page
      .locator('crombolo-workspaces-page')
      .getByRole('button', { name: 'Publish', exact: true })
      .click()
    await confirmPublish(page)
    await expect(page).toHaveURL(/view=published&change=[0-9a-f-]+/, { timeout: 15_000 })
    expect(await read()).toBe(changed)
  } finally {
    const back = await page.request.put(at, { data: { content: mains } })
    expect(back.status()).toBe(200)
  }
})
