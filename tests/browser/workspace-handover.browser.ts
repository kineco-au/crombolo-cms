/**
 * Story 682: saving a user without the group that let them change pages asks who takes
 * their open workspace. Cancel saves nothing; a new owner found by search, then Reassign
 * workspaces, saves the change and hands the workspace over.
 */
import { expect, goToSection, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test("taking away a person's rights hands their open workspace to a new owner", async ({
  page,
  browser,
  diagnostics,
}) => {
  await signIn(page)
  const GROUP = unique('Savers')
  const NAME = unique('Priya')
  const email = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const group = await page.request.post(`${API}/user-group`, {
    data: {
      name: GROUP,
      alias: GROUP.replace(/\W/g, ''),
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      fallbackPermissions: [
        'Umb.Document.Read',
        'Umb.Document.Update',
        'Umb.Document.PropertyValue.Write',
      ],
      permissions: [],
    },
  })
  expect(group.status()).toBe(201)
  const groupKey = group.headers()['umb-generated-resource'] as string
  const groups = (await (await page.request.get(`${API}/user-group?take=100`)).json()) as {
    items: Array<{ id: string; alias: string }>
  }
  const translators = groups.items.find((g) => g.alias === 'translator')?.id as string
  const created = await page.request.post(`${API}/user`, {
    data: {
      kind: 'Default',
      email,
      userName: email,
      name: NAME,
      userGroupIds: [{ id: groupKey }, { id: translators }],
    },
  })
  expect(created.status()).toBe(201)
  const userKey = created.headers()['umb-generated-resource'] as string
  const { resetPassword } = (await (
    await page.request.post(`${API}/user/${userKey}/reset-password`)
  ).json()) as { resetPassword: string }

  // Their own workspace, opened in their own session.
  const context = await browser.newContext()
  const priya = await context.newPage()
  diagnostics.attach(priya)
  await signIn(priya, { login: email, password: resetPassword })
  const WORKSPACE = unique('Spring campaign')
  const opened = await priya.request.post(WORKSPACES, { data: { name: WORKSPACE } })
  expect(opened.status()).toBe(201)
  const workspace = ((await opened.json()) as { key: string }).key
  await context.close()

  const ownerOf = async () =>
    (
      (await (await page.request.get(`${WORKSPACES}/${workspace}`)).json()) as {
        ownerKey: string
      }
    ).ownerKey
  const removeGroupAndSave = async () => {
    const editor = page.locator('umb-user-workspace-editor')
    await editor
      .locator('umb-user-group-ref')
      .filter({ hasText: GROUP })
      .getByRole('button', { name: 'Remove' })
      .click()
    const confirm = page.locator('umb-confirm-modal')
    if (await confirm.isVisible().catch(() => false))
      await confirm.getByRole('button', { name: 'Remove' }).click()
    await page
      .locator('umb-workspace-footer')
      .getByRole('button', { name: 'Save', exact: true })
      .click()
  }

  await goToSection(page, 'Users')
  await page
    .locator('umb-section-sidebar')
    .getByRole('link', { name: 'Users', exact: true })
    .click()
  await page.getByRole('link', { name: NAME, exact: true }).click()
  await settle(page)
  await removeGroupAndSave()

  const prompt = page.getByRole('dialog', { name: `${NAME}'s workspaces need a new owner` })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await expect(prompt.getByText(WORKSPACE)).toBeVisible()
  await expect(prompt.getByText('Open', { exact: true })).toBeVisible()
  const reassign = prompt.getByRole('button', { name: 'Reassign workspaces' })
  await expect(reassign).toBeDisabled()

  // Cancel: nothing saved, the workspace still theirs.
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(prompt).toBeHidden()
  const groupsOf = async () =>
    (
      (await (await page.request.get(`${API}/user/${userKey}`)).json()) as {
        userGroupIds: Array<{ id: string }>
      }
    ).userGroupIds.map((g) => g.id)
  expect(await groupsOf()).toContain(groupKey)
  expect(await ownerOf()).toBe(userKey)

  // Saved again, a new owner found by search.
  await page.reload()
  await settle(page)
  await removeGroupAndSave()
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('combobox', { name: 'New owner' }).fill('admin')
  await prompt.getByRole('option').first().click()
  await reassign.click()
  await expect(prompt).toBeHidden({ timeout: 30_000 })
  await expect.poll(groupsOf).not.toContain(groupKey)
  expect(await ownerOf()).not.toBe(userKey)
})
