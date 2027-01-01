/**
 * Story 1274: a page picked outside somebody's start folder isn't named to them, in the picker or
 * in the question when it is removed, and can be removed.
 */
import type { Page } from '@playwright/test'
import { editInNewWorkspace, expect, inMain, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const id = Math.random().toString(36).slice(2, 7)
const WORDS = 'A page you may not open'

const post = async (page: Page, path: string, data: object, headers = {}) => {
  const made = await page.request.post(`${API}${path}`, { data, headers })
  expect(made.status(), `${path}: ${await made.text()}`).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

test('a page picked outside the start folder isn’t named, and can be removed', async ({
  page,
  browser,
  diagnostics,
}) => {
  await signIn(page)
  const picker = await inMain(page, (headers) =>
    post(
      page,
      '/data-type',
      {
        name: `Any page ${id}`,
        editorAlias: 'Umbraco.ContentPicker',
        editorUiAlias: 'Umb.PropertyEditorUi.DocumentPicker',
        values: [],
        parent: null,
      },
      headers,
    ),
  )
  const [type, group] = [crypto.randomUUID(), crypto.randomUUID()]
  await inMain(page, (headers) =>
    post(
      page,
      '/document-type',
      {
        id: type,
        alias: `linker${id}`,
        name: `Linker ${id}`,
        description: null,
        icon: 'icon-document',
        allowedAsRoot: true,
        variesByCulture: false,
        variesBySegment: false,
        isElement: false,
        parent: null,
        collection: null,
        allowedTemplates: [],
        defaultTemplate: null,
        cleanup: {
          preventCleanup: false,
          keepAllVersionsNewerThanDays: null,
          keepLatestVersionPerDayForDays: null,
        },
        allowedDocumentTypes: [],
        compositions: [],
        containers: [{ id: group, parent: null, name: 'Links', type: 'Group', sortOrder: 0 }],
        properties: [
          {
            id: crypto.randomUUID(),
            container: { id: group },
            alias: 'linked',
            name: 'Linked page',
            description: null,
            dataType: { id: picker },
            sortOrder: 0,
            variesByCulture: false,
            variesBySegment: false,
            validation: {
              mandatory: false,
              mandatoryMessage: null,
              regEx: null,
              regExMessage: null,
            },
            appearance: { labelOnTop: false },
          },
        ],
      },
      headers,
    ),
  )
  const [secret, home] = await inMain(page, async (headers) => {
    const make = (name: string, values: object[]) =>
      post(
        page,
        '/document',
        {
          documentType: { id: type },
          template: null,
          parent: null,
          values,
          variants: [{ culture: null, segment: null, name }],
        },
        headers,
      )
    const away = await make(`Secret plan ${id}`, [])
    const linked = { alias: 'linked', culture: null, segment: null, value: away }
    return [away, await make(`Start here ${id}`, [linked])]
  })
  expect(secret).not.toBe(home)
  const editors = await post(page, '/user-group', {
    name: `Starters ${id}`,
    alias: `starters${id}`,
    sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: false,
    documentStartNode: { id: home },
    mediaRootAccess: false,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: [
      'Umb.Document.Read',
      'Umb.Document.Create',
      'Umb.Document.Update',
      'Umb.Document.PropertyValue.Write',
    ],
    permissions: [],
  })
  const email = `starter-${id}@example.com`
  const user = await post(page, '/user', {
    kind: 'Default',
    email,
    userName: email,
    name: 'Starter',
    userGroupIds: [{ id: editors }],
  })
  const reset = await page.request.post(`${API}/user/${user}/reset-password`)
  const { resetPassword } = (await reset.json()) as { resetPassword: string }

  const context = await browser.newContext()
  const editor = await context.newPage()
  diagnostics.attach(editor)
  await signIn(editor, { login: email, password: resetPassword })
  await editor.goto(`/crombolo/section/content/workspace/document/edit/${home}`)
  await settle(editor)
  const picked = editor.locator('umb-input-document')
  await expect(picked).toContainText(WORDS, { timeout: 30_000 })
  await expect(editor.getByText('Secret plan')).toHaveCount(0)

  await editInNewWorkspace(editor)
  await expect(picked).toContainText(WORDS, { timeout: 30_000 })
  await expect(editor.getByText('Secret plan')).toHaveCount(0)
  await picked.getByRole('button', { name: 'Remove' }).click()
  const asks = editor.locator('umb-confirm-modal')
  await expect(asks).toContainText(WORDS)
  await expect(asks).not.toContainText('Secret plan')
  await asks.getByRole('button', { name: 'Remove' }).click()
  await expect(picked).not.toContainText(WORDS)
  await context.close()
})
