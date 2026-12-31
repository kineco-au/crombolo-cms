/**
 * Story 747: a form's type made in the type designer from nothing, a form made from it with *New
 * form*, drawn by a page, sent, and its entry found in the Inbox; and the editor's panel, which
 * follows the file and stays as it was left.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, publishWorkspace, signIn, test, workInMain, workInWorkspace } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const STRUCTURE = '/crombolo/section/content/structure'
const PANEL = 'crombolo-form-editor [slot="panel"]'

/** A name of the test's own, so that a run again beside another finds nothing of its. */
const own = (name: string) =>
  `${name} ${Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .slice(0, 5)}`
const camel = (name: string) =>
  name.toLowerCase().replace(/ ([a-z])/g, (_, letter: string) => letter.toUpperCase())

/** The name of a type or a field, before its alias in the same box. */
const nameOf = (place: Locator) =>
  place.locator('umb-input-with-alias').getByRole('textbox').first()

async function addField(
  page: Page,
  name: string,
  dataType: string,
  more: (settings: Locator) => Promise<void> = async () => {},
) {
  await page.getByRole('button', { name: 'Add a field' }).click()
  const settings = page.locator('crombolo-form-field-modal')
  await nameOf(settings).fill(name)
  await settings.getByLabel('Data type').selectOption({ label: dataType })
  await more(settings)
  await settings.getByRole('button', { name: 'Submit' }).click()
  await expect(settings).toHaveCount(0)
}

const fileText = async (page: Page, path: string, headers: Record<string, string>) =>
  (
    (await (
      await page.request.get(`${API}/partial-view/${encodeURIComponent(path)}`, { headers })
    ).json()) as {
      content: string
    }
  ).content

test('a type, a form made from it, sent, and its entry in the Inbox', async ({ page }) => {
  test.setTimeout(180_000)
  const typeName = own('Dinner booking')
  const formName = own('Dinner bookings')
  const alias = camel(formName)
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const { headers } = workspace

  // The type, from nothing.
  await page.goto(`${STRUCTURE}/workspace/document-type/create/parent/document-type-root/null/form`)
  await expect(page.locator('crombolo-type-kind')).toHaveText('Form')
  await nameOf(page.locator('umb-content-type-workspace-editor-header')).fill(typeName)
  await addField(page, 'Guest', 'Textstring', async (settings) => {
    await settings.getByLabel('Mandatory').check()
  })
  await addField(page, 'Guests', 'Numeric', async (settings) => {
    await settings.getByLabel('Minimum').fill('1')
    await settings.getByLabel('Maximum').fill('12')
  })
  await addField(page, 'Seat', 'Dropdown', async (settings) => {
    await settings.getByLabel('Choices', { exact: true }).fill('Window\nBar')
    for (const [at, field, rule, value] of [
      [0, 'Guests', 'is greater than', '1'],
      [1, 'Guest', 'is not empty', undefined],
    ] as const) {
      await settings.getByRole('button', { name: 'Add a rule' }).click()
      const row = settings.locator('fieldset li').nth(at)
      await row.getByLabel('Field', { exact: true }).selectOption({ label: field })
      await row.getByLabel('Rule', { exact: true }).selectOption({ label: rule })
      if (value) await row.getByLabel('Value', { exact: true }).fill(value)
    }
  })
  await expect(page.getByRole('list', { name: 'Fields' }).getByRole('listitem')).toHaveCount(3)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/\/document-type\/edit\//)
  await page.reload()
  await page.getByRole('button', { name: 'Source', exact: true }).click()
  await expect(page.locator('crombolo-type-source-view')).toContainText('max: 12')
  // The editor draws the lines in view alone, so the rest is read from the file.
  const typeKey = /document-type\/edit\/([0-9a-f-]{36})/.exec(page.url())?.[1]
  const files = await page.request.get(`/crombolo/crombolo/api/types/${typeKey}/files`, {
    headers,
  })
  expect(((await files.json()) as { source: { content: string } }).source.content).toContain(
    'greaterThan: 1',
  )

  // The form, from the tree.
  await page.goto(`${STRUCTURE}/forms?new=`)
  const dialog = page.getByRole('dialog', { name: 'New form' })
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled()
  await dialog.getByLabel('Name').fill(formName)
  await dialog.getByLabel('Type').selectOption({ label: typeName })
  await expect(dialog.getByLabel('Action').locator('option').first()).toHaveText('Keep the entries')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(page).toHaveURL(new RegExp(`file=forms%2F${alias}\\.tsx`))
  const panel = page.locator(PANEL)
  await expect(panel.getByRole('link', { name: typeName })).toBeVisible()
  await expect(panel).toContainText('Keep the entries')
  await expect(panel).toContainText('0 entries')
  await expect(panel.getByRole('listitem')).toHaveText(['guest', 'guests', 'seat'])
  expect(await fileText(page, `/forms/${alias}.tsx`, headers)).toContain('{fields.seat}')

  // Drawn by a page of a type of the test's own, all published together.
  const component = `${alias.charAt(0).toUpperCase()}${alias.slice(1)}`
  const pageType = crypto.randomUUID()
  const typed = await page.request.post(`${API}/document-type`, {
    headers,
    data: {
      id: pageType,
      parent: null,
      alias: `${alias}Page`,
      name: `${formName} page`,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: true,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      allowedInLibrary: false,
      properties: [],
      containers: [],
      allowedDocumentTypes: [],
      compositions: [],
      allowedTemplates: [],
      defaultTemplate: null,
      collection: null,
      cleanup: {
        preventCleanup: false,
        keepAllVersionsNewerThanDays: null,
        keepLatestVersionPerDayForDays: null,
      },
    },
  })
  expect(typed.status(), await typed.text()).toBe(201)
  const template = await page.request.put(`/crombolo/crombolo/api/types/${pageType}/template`, {
    headers,
    data: {
      content: `import { ${component} } from '../forms/${alias}.tsx'

export default function DinnerPage() {
  return (
    <html lang="en">
      <head><title>Dinner</title><script src="/crombolo/forms.js" defer /></head>
      <body><main><${component} /></main></body>
    </html>
  )
}
`,
    },
  })
  expect(template.status(), await template.text()).toBe(200)
  const made = await page.request.post(`${API}/document`, {
    headers,
    data: {
      documentType: { id: pageType },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: formName }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  await publishWorkspace(page, workspace)
  await workInMain(page)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  // Development reloads a page once its template is built, which would empty the form as it is filled in.
  await page.route('**/crombolo/dev/live.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  )
  await page.goto(new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname)
  await page.getByRole('textbox', { name: 'Guest' }).fill('Ada Lovelace')
  await page.getByRole('spinbutton', { name: 'Guests' }).fill('4')
  await page.getByRole('combobox', { name: 'Seat' }).selectOption('Bar')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Thank you.')).toBeVisible()

  // Its entry, from the panel's own link.
  await page.goto(`${STRUCTURE}/forms?file=${encodeURIComponent(`forms/${alias}.tsx`)}`)
  await page.locator(PANEL).getByRole('link', { name: '1 entry' }).click()
  await expect(page).toHaveURL(/\/section\/inbox/)
  await expect(page.getByText('Ada Lovelace').first()).toBeVisible()
})

test('over a type editors use, Create waits for a field; the panel follows the file and stays as left', async ({
  page,
  diagnostics,
}) => {
  const formName = own('Page notes')
  const alias = camel(formName)
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  await page.goto(`${STRUCTURE}/forms?new=`)
  const dialog = page.getByRole('dialog', { name: 'New form' })
  await dialog.getByLabel('Name').fill(formName)
  await dialog.getByLabel('Type').selectOption({ label: 'Home Page' })
  const fields = dialog.getByRole('group', { name: 'Fields' })
  await expect(fields.getByRole('checkbox', { checked: true })).toHaveCount(0)
  const create = dialog.getByRole('button', { name: 'Create' })
  await expect(create).toBeDisabled()
  await fields.getByRole('checkbox').first().check()
  await create.click()

  const editor = page.locator('crombolo-form-editor')
  await expect(editor.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator(PANEL).getByRole('listitem')).toHaveCount(1)
  await expect(page.locator(PANEL)).not.toContainText('Not placed')
  // The field is taken out of the markup, and nothing is saved.
  await editor.locator('.view-line', { hasText: '{fields.' }).first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Delete')
  await expect(page.locator(PANEL)).toContainText('Not placed')

  // Closed from the keyboard, it is closed on the next visit too.
  const hide = page.getByRole('button', { name: 'Hide the form panel' })
  await hide.focus()
  await page.keyboard.press('Enter')
  const show = page.getByRole('button', { name: 'Show the form panel' })
  await expect(show).toBeFocused()
  await page.goto(`${STRUCTURE}/forms?file=${encodeURIComponent(`forms/${alias}.tsx`)}`)
  await expect(show).toBeVisible()
  await expect(page.locator(PANEL)).toBeHidden()
  await show.click()

  // The name is taken now, which the browser logs as a request refused.
  diagnostics.allowed.push('409 POST /crombolo/crombolo/api/site-forms', 'status of 409 (Conflict)')
  await page.goto(`${STRUCTURE}/forms?new=`)
  await dialog.getByLabel('Name').fill(formName)
  await create.click()
  await expect(dialog.getByRole('alert')).toHaveText(
    `There is already a form in components/forms/${alias}.tsx.`,
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  const removed = await page.request.delete(
    `${API}/partial-view/${encodeURIComponent(`/forms/${alias}.tsx`)}`,
    { headers },
  )
  expect(removed.ok()).toBe(true)
})
