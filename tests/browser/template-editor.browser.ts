/**
 * The template editor's set-up (story 775): a view is TSX to it, checked as the site's own
 * `tsconfig.json` checks it and against the site's own types, and what Umbraco inserts as Razor is
 * written as TSX.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const NEW_TEMPLATE =
  '/crombolo/section/content/code/workspace/template/create/parent/template-root/null'

interface Monaco {
  code: string
  editor: {
    monacoEditor: {
      focus(): void
      getValue(): string
      setPosition(position: { lineNumber: number; column: number }): void
    }
  }
}

const editorOf = (page: Page) => page.locator('umb-code-editor')
const codeOf = (page: Page) =>
  editorOf(page).evaluate((host) => (host as unknown as Monaco).editor.monacoEditor.getValue())

/** Writes a view, its cursor where `|` is. */
async function write(page: Page, marked: string) {
  const before = marked.slice(0, marked.indexOf('|')).split('\n')
  await editorOf(page).evaluate(
    (host, { code, position }) => {
      const element = host as unknown as Monaco
      element.code = code
      element.editor.monacoEditor.setPosition(position)
      element.editor.monacoEditor.focus()
    },
    {
      code: marked.replace('|', ''),
      position: { lineNumber: before.length, column: (before.at(-1) ?? '').length + 1 },
    },
  )
}

const errors = (page: Page) => editorOf(page).locator('.squiggly-error')

test('a template is TSX checked by the site’s types, and what is inserted in it is TSX', async ({
  page,
}) => {
  const monaco: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/external/monaco-editor/')) monaco.push(request.url())
  })
  await signIn(page)
  // Several megabytes, which a session that opens no view never fetches.
  await page.goto('/crombolo/section/content')
  await expect(page.locator('umb-section-sidebar').first()).toBeVisible({ timeout: 30_000 })
  expect(monaco).toEqual([])

  await workInWorkspace(page)
  await page.goto(NEW_TEMPLATE)
  await expect(editorOf(page)).toContainText('export default function Template({ model }')
  expect(monaco.length).toBeGreaterThan(0)

  // One mistake, which only `strict` finds: once it is underlined the view has been checked, and
  // nothing else in it is wrong, the markup, the `.ts` import and the site's own type included.
  await write(
    page,
    `import type { PageProps } from '@crombolo/crombolo'
import { homePage } from './content-types/homePage.type.ts'

const loud = (words) => words

export default function Template({ model }: PageProps<typeof homePage>) {
  return (
    <main className="home">
      <h1>{loud(model.text('title'))}</h1>
      |
    </main>
  )
}
`,
  )
  await expect(errors(page)).toHaveCount(1, { timeout: 30_000 })

  // A property of the site's own type is offered, and no word of the view's.
  await page.keyboard.type("{model.text('", { delay: 50 })
  await page.keyboard.press('Control+Space')
  await expect(
    page.locator('.suggest-widget .monaco-list-row', { hasText: /^title/ }).first(),
  ).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('Escape')

  // What Umbraco's own inserts hand the editor, Razor all of them.
  const insert = (razor: string) =>
    page.locator('umb-templating-insert-menu').evaluate((menu, value) => {
      ;(menu as unknown as { value: string }).value = value
      menu.dispatchEvent(new CustomEvent('insert'))
    }, razor)
  await write(
    page,
    `import type { PageProps } from '@crombolo/crombolo'

export default function Template({ model }: PageProps) {
  return <main>|</main>
}
`,
  )
  await insert('@Model.Value("title")')
  await expect.poll(() => codeOf(page)).toContain("<main>{model.text('title')}</main>")
  await insert('@await Html.PartialAsync("shared/footer")')
  await expect.poll(() => codeOf(page)).toContain("{model.text('title')}<Footer />")
  expect(await codeOf(page)).toMatch(/^import Footer from '.*shared\/footer\.tsx'$/m)
  expect(await codeOf(page)).not.toContain('@Model')
})
