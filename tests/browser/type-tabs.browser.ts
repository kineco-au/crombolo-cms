/**
 * Story 501: a type's Template is a tab on the type and its Source is on the Content
 * tab, both saved with it by one Save; a type that cannot be changed here opens read-only.
 */
import type { Page } from '@playwright/test'
import { expect, inMain, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const TYPES = '/crombolo/crombolo/api/types'
const typeAt = (key: string, view: string) =>
  `/crombolo/section/content/structure/workspace/document-type/edit/${key}/view/${view}`

async function typeKey(page: Page, alias: string): Promise<string> {
  const search = await page.request.get(`${API}/tree/document-type/root?take=100`)
  const items = ((await search.json()) as { items: { id: string; name: string }[] }).items
  for (const item of items) {
    const type = (await (await page.request.get(`${API}/document-type/${item.id}`)).json()) as {
      alias: string
    }
    if (type.alias === alias) return item.id
  }
  throw new Error(`There is no type ${alias}.`)
}

const files = async (page: Page, key: string, headers: Record<string, string> = {}) =>
  (await (await page.request.get(`${TYPES}/${key}/files`, { headers })).json()) as {
    template?: string | null
    source?: { content: string }
  }

/** The code editor's text, read through monaco rather than what it has drawn. */
const editorText = (page: Page) =>
  page.locator('umb-code-editor').evaluate((host) => {
    const element = host as unknown as {
      editor?: { monacoEditor?: { getModel(): { getValue(): string; uri: object } | null } }
    }
    const model = element.editor?.monacoEditor?.getModel()
    return { text: model?.getValue() ?? '', uri: String(model?.uri ?? '') }
  })

const typeInEditor = async (page: Page, text: string) => {
  await page.locator('umb-code-editor .monaco-editor').first().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

test('a type’s name and description fit its header, over nothing below', async ({ page }) => {
  await signIn(page)
  const key = await typeKey(page, 'homePage')
  for (const view of ['design', 'template']) {
    await page.goto(typeAt(key, view))
    const description = page.locator('umb-content-type-workspace-editor-header >> #description')
    await expect(description).toBeVisible()
    const below = page.locator('umb-workspace-editor umb-body-layout >> #main').first()
    await expect
      .poll(async () => {
        const [a, b] = [await description.boundingBox(), await below.boundingBox()]
        return a && b ? a.y + a.height <= b.y : false
      }, view)
      .toBe(true)
  }
})

test('a page type has Content and Template tabs, Source on Content, and no Templates', async ({
  page,
}) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const key = await typeKey(page, 'homePage')
  await page.goto(typeAt(key, 'template'))
  const tabs = page.locator('umb-workspace-editor uui-tab')
  // Template follows Content: the two a developer moves between.
  await expect
    .poll(async () => (await tabs.allInnerTexts()).map((text) => text.trim()))
    .toEqual(['Content', 'Template', 'Settings'])
  await expect(tabs.filter({ hasText: 'Templates' })).toHaveCount(0)

  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await expect
    .poll(async () => (await editorText(page)).text)
    .toBe((await files(page, key, headers)).template)
  expect((await editorText(page)).uri).toContain('/components/content-types/')

  await tabs.filter({ hasText: /^\s*Content\s*$/ }).click()
  const view = page.getByRole('group', { name: 'View' })
  await expect(page.getByRole('button', { name: 'Compositions' })).toBeVisible()
  await view.getByRole('button', { name: 'Source' }).click()
  await expect
    .poll(async () => (await editorText(page)).text)
    .toBe((await files(page, key, headers)).source?.content)
  await expect(page.getByRole('button', { name: 'Compositions' })).toHaveCount(0)
  await view.getByRole('button', { name: 'Design' }).click()
  await expect(page.getByRole('button', { name: 'Compositions' })).toBeVisible()
})

/** Story 923: the compositions the open type is offered, by name. */
async function offered(page: Page, address: string) {
  await page.goto(address)
  await page.getByRole('button', { name: /^Compositions/ }).click()
  const named = (name: string) =>
    page.locator(`umb-composition-picker-modal uui-menu-item[label="${name}"]`)
  await expect(named('Caching')).toBeVisible()
  return named
}

test('a page type that does not vary by language is offered no composition that does', async ({
  page,
}) => {
  await signIn(page)
  await workInWorkspace(page)
  const named = await offered(page, typeAt(await typeKey(page, 'everyEditor'), 'design'))
  await expect(named('Block only')).toBeVisible()
  await expect(named('Variant page')).toHaveCount(0)
})

test('a new form is offered compositions alone, before it is saved', async ({ page }) => {
  await signIn(page)
  await workInWorkspace(page)
  const named = await offered(
    page,
    '/crombolo/section/content/structure/workspace/document-type/create/parent/document-type-root/null/form',
  )
  for (const name of ['Block only', 'Every editor', 'Variant page'])
    await expect(named(name)).toHaveCount(0)
})

test('a media type has Content with Design and Source, and no Source tab', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/tree/media-type/root?take=100&foldersOnly=false`)
  ).json()) as { items: { id: string; name: string }[] }
  const video = types.items.find((item) => item.name === 'Video')
  expect(video).toBeDefined()
  await page.goto(
    `/crombolo/section/content/structure/workspace/media-type/edit/${video?.id}/view/design`,
  )
  const tabs = page.locator('umb-workspace-editor uui-tab')
  await expect
    .poll(async () => (await tabs.allInnerTexts()).map((text) => text.trim()))
    .toEqual(['Content', 'Settings'])
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Source' }).click()
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await expect.poll(async () => (await editorText(page)).text).toContain('Video')
})

test('a template that does not compile is refused, and neither it nor the type is saved', async ({
  page,
  diagnostics,
}) => {
  // The refusal is the server's answer, and the point of the test.
  diagnostics.allowed.push('/template/check {"message":"Syntax Error', '/template/check)')
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const key = await typeKey(page, 'contentPage')
  const before = await files(page, key, headers)
  await page.goto(typeAt(key, 'template'))
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await typeInEditor(page, '\nexport const broken = <p>\n')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Line \d+:/).first()).toBeVisible()
  expect((await files(page, key, headers)).template).toBe(before.template)
})

test('a block type with no template offers one, and makes it', async ({ page }) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const key = await typeKey(page, 'quote')
  await page.goto(typeAt(key, 'template'))
  await expect(page.getByRole('heading', { name: 'No template created' })).toBeVisible()
  await expect(page.getByText('Create the markup template for this type.')).toBeVisible()
  await page.getByRole('button', { name: 'New template' }).click()
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  expect((await files(page, key, headers)).template).toContain('BlockProps')
})

/** Replaces the editor's text, as a paste would. */
const setEditorText = (page: Page, text: string) =>
  page.locator('umb-code-editor').evaluate((host, value) => {
    const element = host as unknown as {
      editor?: { monacoEditor?: { getModel(): { setValue(v: string): void } | null } }
    }
    element.editor?.monacoEditor?.getModel()?.setValue(value)
  }, text)

/** What monaco underlines in the open file, by message. */
const underlined = (page: Page) =>
  page.locator('umb-code-editor').evaluate(async (host) => {
    const element = host as unknown as {
      editor?: { monacoEditor?: { getModel(): { uri: object } | null } }
    }
    const model = element.editor?.monacoEditor?.getModel()
    if (!model) return []
    const specifier = '@umbraco-cms/backoffice/external/monaco-editor'
    const { monaco } = (await import(specifier)) as {
      monaco: { editor: { getModelMarkers(f: { resource: object }): { message: string }[] } }
    }
    return monaco.editor.getModelMarkers({ resource: model.uri }).map((marker) => marker.message)
  })

async function newPage(page: Page, typeAlias: string, name: string): Promise<string> {
  const type = await typeKey(page, typeAlias)
  const created = await inMain(page, (headers) =>
    page.request.post(`${API}/document`, {
      headers,
      data: {
        documentType: { id: type },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
    }),
  )
  expect(created.status()).toBe(201)
  return created.headers()['umb-generated-resource'] as string
}

test('the properties panel finds, and writes a property at the cursor', async ({ page }) => {
  await signIn(page)
  await workInWorkspace(page)
  await page.goto(typeAt(await typeKey(page, 'homePage'), 'template'))
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Properties' })).toBeVisible()
  const panel = page.locator('crombolo-type-template-view [slot="panel"]')
  await panel.getByRole('textbox', { name: 'Find' }).fill('title')
  await expect(panel.getByRole('button', { name: /^Title/ })).toBeVisible()
  await expect(panel.getByRole('button', { name: /Body/ })).toHaveCount(0)
  await setEditorText(page, '')
  await panel.getByRole('button', { name: /^Title/ }).click()
  await expect.poll(async () => (await editorText(page)).text).toBe("{model.value('title')}")
})

test('a panel closed on a template is still closed on an action, and opens over a narrow editor (story 759)', async ({
  page,
}) => {
  await signIn(page)
  const template = typeAt(await typeKey(page, 'homePage'), 'template')
  const editor = page.locator('umb-code-editor')
  /** The editor's right edge and the panel's sides. */
  const sides = async (name: string) => {
    const code = await editor.boundingBox()
    const panel = await page.getByRole('complementary', { name }).boundingBox()
    if (!code || !panel) throw new Error('not drawn')
    return {
      code: Math.round(code.x + code.width),
      from: Math.round(panel.x),
      to: Math.round(panel.x + panel.width),
    }
  }

  await page.goto(template)
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  const hide = page.getByRole('button', { name: 'Hide the properties panel' })
  await expect(hide).toHaveAttribute('aria-expanded', 'true')
  const beside = await sides('Properties')
  expect(beside.code).toBe(beside.from)
  expect(beside.to).toBe(page.viewportSize()?.width)

  await hide.focus()
  await page.keyboard.press('Enter')
  const show = page.getByRole('button', { name: 'Show the properties panel' })
  await expect(show).toBeFocused()
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('textbox', { name: 'Find' })).toBeHidden()

  await page.goto('/crombolo/section/content/structure/actions?module=notes.ts')
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  const actions = page.getByRole('button', { name: 'Show the actions panel' })
  await expect(actions).toBeVisible()
  await expect(page.locator('crombolo-action-module [slot="panel"]')).toBeHidden()

  await page.setViewportSize({ width: 960, height: 800 })
  await actions.click()
  await expect(page.locator('crombolo-action-module [slot="panel"]')).toBeVisible()
  await expect.poll(async () => (await sides('Actions')).to).toBe(960)
  const over = await sides('Actions')
  expect(over.from).toBeLessThan(over.code)

  await page.goto(template)
  await expect(page.getByRole('button', { name: 'Hide the properties panel' })).toBeVisible()
})

test('a property the type has not got is underlined, saying so', async ({ page }) => {
  await signIn(page)
  await workInWorkspace(page)
  await page.goto(typeAt(await typeKey(page, 'homePage'), 'template'))
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await setEditorText(
    page,
    `import type { PageProps } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

export default function Home({ model }: PageProps<typeof homePage>) {
  return <p>{model.value('subtitle')}</p>
}
`,
  )
  await expect
    .poll(() => underlined(page), { timeout: 20_000 })
    .toContain("Home Page has no property 'subtitle'.")
})

test('Preview saves and opens a page of the type, and its menu lists the type’s pages', async ({
  page,
}) => {
  await signIn(page)
  await workInWorkspace(page)
  const name = `Preview ${Math.random().toString(36).slice(2, 7)}`
  await newPage(page, 'homePage', name)
  await page.goto(typeAt(await typeKey(page, 'homePage'), 'template'))
  const preview = page.locator(
    '[data-mark="workspace-action:Crombolo.WorkspaceAction.DocumentType.Preview"]',
  )
  await expect(preview).toBeVisible()
  const opened = page.context().waitForEvent('page')
  await preview.click()
  const previewed = await opened
  await expect.poll(() => previewed.url()).toContain('preview')
  await previewed.close()

  // Save has a menu of its own beside it (story 777).
  await page
    .locator('umb-workspace-action-menu')
    .filter({ has: page.locator('crombolo-type-preview-pages') })
    .getByRole('button', { name: 'View more options' })
    .click()
  await expect(page.locator('crombolo-type-preview-pages').getByText(name)).toBeVisible()
})

test('Preview in Main opens a page of the type, and asks and saves nothing', async ({ page }) => {
  await signIn(page)
  await newPage(page, 'homePage', `Preview ${Math.random().toString(36).slice(2, 7)}`)
  await page.goto(typeAt(await typeKey(page, 'homePage'), 'template'))
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT') sent.push(request.url())
  })
  const opened = page.context().waitForEvent('page')
  await page
    .locator('[data-mark="workspace-action:Crombolo.WorkspaceAction.DocumentType.Preview"]')
    .click()
  const previewed = await opened
  await expect.poll(() => previewed.url()).toContain('preview')
  await previewed.close()
  expect(sent).toEqual([])
})

test('a block type has no Preview', async ({ page }) => {
  await signIn(page)
  await page.goto(typeAt(await typeKey(page, 'quote'), 'design'))
  await expect(page.locator('umb-content-type-design-editor')).toBeVisible()
  await expect(
    page.locator('[data-mark="workspace-action:Crombolo.WorkspaceAction.DocumentType.Preview"]'),
  ).toHaveCount(0)
})

test('a page’s Info names its template, offers nothing to choose, and edits it on the type', async ({
  page,
}) => {
  await signIn(page)
  const key = await newPage(page, 'homePage', `Info ${Math.random().toString(36).slice(2, 7)}`)
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await page.getByRole('tab', { name: 'Info' }).click()
  const edit = page.getByRole('link', { name: 'Edit template' })
  await expect(edit).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Choose' })).toHaveCount(0)
  await edit.click()
  await expect(page).toHaveURL(/\/workspace\/document-type\/edit\/[0-9a-f-]+\/view\/template/)
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
})

test('a data type has Source, its file', async ({ page }) => {
  await signIn(page)
  const key = '6e1b4f88-5a2c-4d73-8e90-b3c1a7d5e920'
  await page.goto(`/crombolo/section/content/structure/workspace/data-type/edit/${key}`)
  await page
    .locator('umb-workspace-editor uui-tab')
    .filter({ hasText: /^\s*Source\s*$/ })
    .click()
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await expect
    .poll(async () => (await editorText(page)).text)
    .toContain('export const quotePicker = dataType({')
})

test('a type made in a workspace is known to its own template there (story 1357)', async ({
  page,
}) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const word = `recipe${Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .slice(0, 5)}`
  const key = crypto.randomUUID()
  const made = await page.request.post(`${API}/document-type`, {
    headers,
    data: {
      id: key,
      parent: null,
      alias: word,
      name: word,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: true,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      allowedInLibrary: false,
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
      containers: [],
      properties: [],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  await page.goto(typeAt(key, 'template'))
  await page.getByRole('button', { name: 'New template' }).click()
  await expect(page.locator('umb-code-editor .monaco-editor')).toBeVisible()
  await expect.poll(async () => (await editorText(page)).text).toContain(`${word}.type.ts`)
  // A mistake added shows that the file has been checked, and that it is the only one.
  await typeInEditor(page, '\nconst wrong: number = "one"\n')
  await expect
    .poll(async () => (await underlined(page)).length, { timeout: 20_000 })
    .toBeGreaterThan(0)
  expect(await underlined(page)).toEqual(["Type 'string' is not assignable to type 'number'."])
})
