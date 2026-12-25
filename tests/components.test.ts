/**
 * `components check`, `components list` and the asset trees beside them.
 *
 * A component is loaded when a request renders it, so one that does not compile
 * is a 500 waiting for a visitor. These hold the check to catching that — and to
 * the rule that replaced the old directory split: a component is a template
 * because a content type names it, at whatever depth it sits.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Renderer } from '@crombolo/render'
import {
  assetDirs,
  assetScaffold,
  checkComponents,
  componentFileFor,
  componentScaffold,
  emailScaffold,
  findGaps,
  gapsIn,
  isSafeAlias,
  listAssets,
  listComponents,
  loadConfig,
} from '@crombolo/server'
import { alteredIn } from '../packages/server/src/altered-values.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const GOOD = `import type { PageProps } from '@crombolo/crombolo'

export default function Page({ model }: PageProps) {
  return <main>{model.text('title')}</main>
}
`

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function site(files: Record<string, string>): { root: string; componentsDir: string } {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'views-'))
  dirs.push(root)
  for (const [name, content] of Object.entries(files)) {
    const file = join(root, name)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
  }
  return { root, componentsDir: join(root, 'components') }
}

describe('what is in components/', () => {
  test('is every .tsx at any depth, aliased by its path', () => {
    const { componentsDir } = site({
      'components/content-types/homePage.tsx': GOOD,
      'components/shared/layout.tsx': GOOD,
      'components/spare.tsx': GOOD,
      'components/notes.md': 'not a component',
    })
    // The alias carries the folder, which is what lets two files share a
    // basename and still be told apart by the schema.
    expect(listComponents(componentsDir)).toEqual([
      {
        alias: 'content-types/homePage',
        path: join(componentsDir, 'content-types', 'homePage.tsx'),
      },
      { alias: 'shared/layout', path: join(componentsDir, 'shared', 'layout.tsx') },
      { alias: 'spare', path: join(componentsDir, 'spare.tsx') },
    ])
  })

  test('is nothing at all when there is no components directory', () => {
    const { root } = site({ 'schema/schema.ts': SCHEMA_TS })
    expect(listComponents(join(root, 'components'))).toEqual([])
  })

  test('tells the same basename apart by its folder', () => {
    // The old layout could not express this: one flat level of templates meant
    // one file per alias, full stop.
    const { componentsDir } = site({
      'components/content-types/card.tsx': GOOD,
      'components/shared/card.tsx': GOOD,
    })
    expect(listComponents(componentsDir).map((c) => c.alias)).toEqual([
      'content-types/card',
      'shared/card',
    ])
  })
})

describe('an alias is a path, so it has to stay inside the root', () => {
  test('refuses one that climbs out, is absolute, or is a drive', () => {
    for (const alias of ['../secrets', 'a/../../b', '/etc/passwd', 'C:/x', '', 'a//b', '.'])
      expect([alias, isSafeAlias(alias)]).toEqual([alias, false])
  })

  test('allows a plain name and a nested one', () => {
    for (const alias of ['homePage', 'content-types/homePage', 'a/b/c'])
      expect([alias, isSafeAlias(alias)]).toEqual([alias, true])
  })

  test('componentFileFor throws rather than resolving outside the root', () => {
    const { componentsDir } = site({})
    expect(() => componentFileFor(componentsDir, '../escape')).toThrow()
  })
})

describe('where the components live', () => {
  test('moving them moves nothing else', () => {
    const { root } = site({ 'components/homePage.tsx': GOOD })
    const moved = loadConfig({ componentsDir: join(root, 'elsewhere') }, root)
    expect(moved.componentsDir).toBe(join(root, 'elsewhere'))
  })

  /**
   * App_Plugins is gone (`docs/bundles.md`): backoffice extensions are the
   * site's npm dependencies, so there is no plugin directory to point anywhere.
   */
  test('there is no plugin directory setting any more', () => {
    const { root } = site({ 'components/homePage.tsx': GOOD })
    expect('appPluginsDir' in loadConfig({}, root)).toBe(false)
  })
})

describe('checking the components', () => {
  test('passes a site whose components compile', async () => {
    const { root, componentsDir } = site({ 'components/homePage.tsx': GOOD })
    const report = await checkComponents({
      componentsDir,
      siteDir: root,
      declaredComponents: ['homePage'],
    })
    expect(report.problems).toEqual([])
    expect(report.components).toHaveLength(1)
    expect(report.declared).toEqual(['homePage'])
  })

  test('catches a syntax error, and says which line', async () => {
    const { root, componentsDir } = site({
      'components/broken.tsx': 'export default function Broken() {\n  return <p>{oops\n}\n',
    })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.problems).toHaveLength(1)
    // Bun's own message is a bare "Syntax Error", so the position is the part
    // worth having: without it the report says nothing anybody can act on.
    expect(report.problems[0]?.file).toMatch(/components\/broken\.tsx:\d+/)
  })

  test('catches an import that does not resolve, which a render would die on', async () => {
    const { root, componentsDir } = site({
      'components/bad.tsx': `import { nope } from './nowhere.ts'\nexport default () => <p>{nope}</p>\n`,
    })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0]?.message).toContain('nowhere.ts')
  })

  /**
   * It resolves today and breaks the moment the view is rendered from a
   * snapshot, which copies the tree and nothing above it. Caught at check time,
   * where the message can explain itself.
   */
  test('refuses a relative import that climbs out of components/', async () => {
    const { root, componentsDir } = site({
      'lib/format.ts': 'export const f = (s: string) => s\n',
      'components/homePage.tsx': `import { f } from '../lib/format.ts'\nexport default () => f('x')\n`,
    })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.problems.map((p) => p.message).join('\n')).toContain('outside components/')
  })

  test('allows an import that stays inside the tree', async () => {
    const { root, componentsDir } = site({
      'components/shared/layout.tsx': GOOD,
      'components/content-types/homePage.tsx': `import '../shared/layout.tsx'\nexport default () => 'x'\n`,
    })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.problems.filter((p) => p.message.includes('outside components/'))).toEqual([])
  })

  test('reports a template a content type declares and nothing provides', async () => {
    const { root, componentsDir } = site({ 'components/homePage.tsx': GOOD })
    const report = await checkComponents({
      componentsDir,
      siteDir: root,
      declaredComponents: ['homePage', 'contentPage'],
    })
    expect(report.problems).toHaveLength(1)
    expect(report.problems[0]?.message).toContain('contentPage')
  })

  test('says nothing about a component no type declares', async () => {
    const { root, componentsDir } = site({
      'components/homePage.tsx': GOOD,
      'components/spare.tsx': GOOD,
    })
    const report = await checkComponents({
      componentsDir,
      siteDir: root,
      declaredComponents: ['homePage'],
    })
    expect(report.problems).toEqual([])
  })

  test('says types were not checked when the site has no tsconfig.json: the compiler ships (499)', async () => {
    const { root, componentsDir } = site({ 'components/homePage.tsx': GOOD })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.types.checked).toBe(false)
    expect(report.types.note).toBe('types were not checked: no tsconfig.json here')
    expect(report.types.problems).toEqual([])
  })
})

describe('what a click in the preview cannot find (story 582)', () => {
  const altered = (body: string) => alteredIn(`export default ({ model }) => ${body}`)

  test('a value altered, or put among other words, as it is written', () => {
    expect(
      altered(`(
  <main>
    <h1>{model.text('title').toUpperCase()}</h1>
    <p>Since {model.text('year').slice(0, 4)}</p>
    <p>{\`£\${model.text('price')}\`}</p>
    <p>{'by ' + model.text('author')}</p>
    {model.text('note') ? <i>{model.text('note').replace('a', 'b').slice(1)}</i> : null}
  </main>
)`),
    ).toEqual([
      { line: 3, field: 'title' },
      { line: 4, field: 'year' },
      { line: 5, field: 'price' },
      { line: 6, field: 'author' },
      { line: 7, field: 'note' },
    ])
  })

  test('and nothing of one written as it is, tested, in an attribute or in a comment', () => {
    expect(
      altered(`{
  const first = model.text('title').slice(0, 1)
  return <main id={\`a-\${model.text('id')}\`} class={model.text('kind').toLowerCase()}>
    {model.text('title')}
    {dictionary(\`kind.\${model.text('kind')}\`)}
    {model.text('kind').toLowerCase() === 'x' && <b>{model.text('kind')}</b>}
    {/* {model.text('title').toUpperCase()} */}
    {model.value('rows').map((row) => <p>{row.text('title')}</p>)}
  </main>
}`),
    ).toEqual([])
  })
})

describe('the gaps in a template (story 281)', () => {
  const IMPORT = "import { Gap } from '@crombolo/crombolo'\n"

  test('reads a tag over several lines, with the line it starts on', () => {
    expect(
      gapsIn(`${IMPORT}export default () => (
  <main>
    <Gap
      reason="The shop"
      was='Basket()'
    >
      <p>Call us</p>
    </Gap>
    <Gap reason="Second" />
  </main>
)`),
    ).toEqual([
      { line: 4, reason: 'The shop', was: 'Basket()' },
      { line: 10, reason: 'Second', was: null },
    ])
  })

  test('follows a renamed import', () => {
    const source = `import { Blocks, Gap as Hole, type Child } from '@crombolo/crombolo'\nconst a = <Hole reason="Here" />\n`
    expect(gapsIn(source)).toEqual([{ line: 2, reason: 'Here', was: null }])
  })

  test('reads strings in braces and entities, as JSX would', () => {
    expect(
      gapsIn(`${IMPORT}const a = <Gap reason={"a \\"b\\""} was="x &quot;y&quot; &#38; z" />`),
    ).toEqual([{ line: 2, reason: 'a "b"', was: 'x "y" & z' }])
    expect(gapsIn(`${IMPORT}const a = <Gap reason={\`plain\`} />`)[0]?.reason).toBe('plain')
  })

  test('still reports a gap whose reason is worked out in code, past any other attributes', () => {
    expect(
      gapsIn(
        `${IMPORT}const a = <Gap hidden data-x={{ a: '}' }} {...rest} reason={why()} was="Y" />`,
      ),
    ).toEqual([{ line: 2, reason: null, was: 'Y' }])
    expect(gapsIn(`${IMPORT}const a = <Gap reason={\`a \${b}\`} />`)[0]?.reason).toBeNull()
  })

  test('leaves comments alone, and any other Gap', () => {
    expect(
      gapsIn(`${IMPORT}const a = <main>
  {/* <Gap reason="commented" /> */}
  // <Gap reason="noted" />
  <GapFiller />
</main>`),
    ).toEqual([])
    expect(gapsIn(`import { Gap } from './mine.tsx'\nconst a = <Gap reason="Mine" />`)).toEqual([])
  })

  test('stops at a quote that never closes', () => {
    expect(gapsIn(`${IMPORT}const a = <Gap reason="never`)).toEqual([
      { line: 2, reason: null, was: null },
    ])
  })

  test('a site with gaps checks clean, and lists them from where they are', async () => {
    const { root, componentsDir } = site({
      'components/homePage.tsx': `${IMPORT}export default () => <Gap reason="Gone" />\n`,
      'components/broken.tsx': `${IMPORT}export default () => <Gap reason="Broken" ><\n`,
    })
    const gaps = [
      { file: join('components', 'broken.tsx'), line: 2, reason: 'Broken', was: null },
      { file: join('components', 'homePage.tsx'), line: 2, reason: 'Gone', was: null },
    ]
    expect(findGaps(componentsDir, root)).toEqual(gaps)
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.gaps).toEqual(gaps)
    // The syntax error is the one problem: the gaps add none.
    expect(report.problems.map((p) => p.file)).toEqual([expect.stringContaining('broken.tsx')])
  })

  test('a browser part that imports it is refused, as any server code is', async () => {
    const { root, componentsDir } = site({
      'components/shared/counter.tsx': `'use client'\n${IMPORT}export default () => <Gap reason="No" />\n`,
    })
    const report = await checkComponents({ componentsDir, siteDir: root })
    expect(report.problems[0]?.message).toContain('only runs on the server')
  })
})

describe('the files beside the views', () => {
  test('scaffolds a component, which is not a page', () => {
    const { componentsDir } = site({})
    expect(componentFileFor(componentsDir, 'shared/header')).toBe(
      join(componentsDir, 'shared', 'header.tsx'),
    )
    expect(componentFileFor(componentsDir, 'homePage')).toBe(join(componentsDir, 'homePage.tsx'))
    // Named off the file, not the folder it happens to be in.
    const scaffold = componentScaffold('shared/site-header')
    expect(scaffold).toContain('export function SiteHeader(')
    expect(scaffold).not.toContain('export default')
  })

  test('scaffolds an e-mail template that renders the answers it is given', async () => {
    const { componentsDir } = site({
      'components/emails/shell.tsx':
        "import type { EmailLayoutProps } from '@crombolo/crombolo'\nexport default ({ children }: EmailLayoutProps) => <div>{children}</div>\n",
      'components/content-types/home.tsx': GOOD,
      'components/shared/receipt-table.tsx':
        "import type { EmailProps } from '@crombolo/crombolo'\nexport const Table = (_: EmailProps) => <table />\n",
    })
    const file = componentFileFor(componentsDir, 'emails/contact-receipt')
    mkdirSync(join(file, '..'), { recursive: true })
    const scaffold = emailScaffold('emails/contact-receipt')
    expect(scaffold).toContain('export default function ContactReceipt(')
    writeFileSync(file, scaffold)

    const form = {
      alias: 'contactUs',
      name: 'Contact us',
      pages: [],
    }
    const field = (alias: string, values: string[], leftOut = false) => ({
      alias,
      caption: alias.toUpperCase(),
      type: 'shortAnswer',
      values,
      answered: values.length > 0,
      sensitive: leftOut,
      leftOut,
    })
    const renderer = new Renderer({ cache: undefined as never, componentsDir })
    const result = await renderer.renderEmail('emails/contact-receipt', {
      form,
      fields: [field('email', ['a@example.com']), field('topic', []), field('card', [], true)],
      value: () => '',
      entry: { id: null, submittedAt: new Date() },
      site: { name: 'Harbour Books', url: 'https://harbour.example' },
      subject: 'Hello',
    })
    expect(result).toEqual({
      status: 'ok',
      html:
        '<!DOCTYPE html><html lang="en"><body><h1>Contact us</h1><table>' +
        '<tr><th>EMAIL</th><td>a@example.com</td></tr>' +
        '<tr><th>TOPIC</th><td>Not answered</td></tr>' +
        '<tr><th>CARD</th><td>Not included</td></tr>' +
        '</table><p>Sent from <a href="https://harbour.example">Harbour Books</a></p></body></html>',
    })
  })

  test('draws an e-mail template inside its layout, and says what one with no page may read', async () => {
    const { componentsDir } = site({
      'components/emails/shell.tsx':
        'import type { EmailLayoutProps } from \'@crombolo/crombolo\'\nexport default ({ children, site }: EmailLayoutProps) => <html lang="en"><body><header>{site.name}</header>{children}</body></html>\n',
      'components/emails/receipt.tsx':
        "import type { EmailProps } from '@crombolo/crombolo'\nexport const layout = 'emails/shell'\nexport default ({ subject }: EmailProps) => <h1>{subject}</h1>\n",
      'components/emails/asks-for-page.tsx':
        "import { usePage } from '@crombolo/crombolo'\nexport default () => <p>{usePage().model.name}</p>\n",
      'components/emails/broken.tsx':
        "export default function Broken() {\n  throw new Error('the logo is missing')\n}\n",
    })
    const renderer = new Renderer({ cache: undefined as never, componentsDir })
    const draw = (alias: string) =>
      renderer.renderEmail(alias, {
        site: { name: 'Harbour Books', url: 'https://harbour.example' },
        subject: 'Hello',
      } as never)
    expect(await draw('emails/receipt')).toEqual({
      status: 'ok',
      html: '<!DOCTYPE html><html lang="en"><body><header>Harbour Books</header><h1>Hello</h1></body></html>',
    })
    expect(await draw('emails/asks-for-page')).toMatchObject({
      status: 'error',
      message: expect.stringContaining('an e-mail template has no page'),
    })
    expect(await draw('emails/broken')).toMatchObject({
      status: 'error',
      message: expect.stringContaining('the logo is missing'),
    })
    expect(await draw('emails/nothing-here')).toEqual({ status: 'missing' })
  })

  test('lists stylesheets and scripts from the places the backoffice edits', () => {
    const { root } = site({
      'css/site.css': 'body { margin: 0 }',
      'css/print/page.css': '@media print {}',
      'scripts/menu.js': 'export {}',
      'scripts/notes.txt': 'not a script',
    })
    const config = { stylesheetsDir: join(root, 'css'), scriptsDir: join(root, 'scripts') }
    expect(listAssets(config)).toEqual([
      { kind: 'stylesheet', name: 'print/page.css', path: join(root, 'css', 'print', 'page.css') },
      { kind: 'stylesheet', name: 'site.css', path: join(root, 'css', 'site.css') },
      { kind: 'script', name: 'menu.js', path: join(root, 'scripts', 'menu.js') },
    ])
    expect(assetDirs(config).stylesheet.extension).toBe('.css')
    expect(assetScaffold('stylesheet', 'site.css')).toContain('/css/site.css')
    expect(assetScaffold('script', 'menu.js')).toContain('/scripts/menu.js')
  })
})
