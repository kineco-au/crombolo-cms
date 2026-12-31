/**
 * Story 252: the CLI describes a site in its own terms. A problem names its
 * definition, the part of it and the command that changes it; a file that does
 * not read is named by its file and line, and the problems it causes elsewhere
 * are dropped; `-o json` keeps the file and line. Then the commands on a SQLite
 * site: a hand edit applied and changed by command, `site show`, `init`.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { loadSchemaDirectory, locateProblems, validateSchemaSet } from '@crombolo/schema'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { describeLocated, problemsOf } from '../packages/cli/src/support/describe.ts'
import { nextMinor } from '../packages/cli/src/support/types.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE_TS = `import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title' },
        body: { type: richtext, name: 'Body' },
      },
    },
  ],
})
`

const SHORT_TEXT = `import { dataType } from '@crombolo/crombolo/schema'

export const shortText = dataType({
  name: 'Short text',
  editor: 'Umbraco.DropDown.Flexible',
  editorUi: 'Umb.PropertyEditorUi.Dropdown',
  config: { items: ['a', 'b'], multiple: false },
})
`

const problemsIn = (schemaDir: string) => {
  const loaded = loadSchemaDirectory(schemaDir)
  return [...loaded.problems, ...validateSchemaSet(loaded.set)]
}

describe('where a problem is', () => {
  let root: string
  beforeAll(() => {
    root = mkdtempSync(join(process.cwd(), 'output', 'site-terms-'))
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  /** A site's files under `root/name`, with its settings file; its schema folder. */
  const site = (name: string, files: Record<string, string>) => {
    const dir = join(root, name)
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS, ...files })
    return join(dir, 'schema')
  }

  test('a key a property does not take: its type, its property, its key and the command', () => {
    const dir = site('unknown-key', {
      'components/content-types/contentPage.type.ts': PAGE_TS.replace(
        "body: { type: richtext, name: 'Body' }",
        "body: { type: richtext, name: 'Body', width: 3 }",
      ),
    })
    const [problem, ...rest] = locateProblems(problemsIn(dir), dir)
    expect(rest).toEqual([])
    expect(problem).toMatchObject({
      file: 'components/content-types/contentPage.type.ts',
      definition: { kind: 'content type', alias: 'contentPage', name: 'Content page' },
      part: { kind: 'property', name: 'body' },
      key: 'width',
    })
    const text = describeLocated(problem as never)
    expect(text).toStartWith('The content type "Content page", its property "body": width')
    expect(text).toEndWith('(`crombolo types property update contentPage body`)')
    expect(text).not.toContain('.type.ts')
  })

  test('a whole-set problem names the part by its alias', () => {
    const dir = site('unknown-type', {
      'components/content-types/contentPage.type.ts': PAGE_TS.replace(
        "body: { type: richtext, name: 'Body' }",
        "body: { type: richtext, name: 'Body', since: 'soon' }",
      ),
    })
    const [problem, ...rest] = locateProblems(problemsIn(dir), dir)
    expect(rest).toEqual([])
    expect(problem).toMatchObject({
      definition: { kind: 'content type', alias: 'contentPage' },
      part: { kind: 'property', name: 'body' },
      key: 'since',
    })
    expect(problem?.message).toBe('"soon" is not a dotted number')
  })

  test('a file that does not read: its file and line, and what it breaks elsewhere dropped', () => {
    const dir = site('broken', {
      'components/content-types/contentPage.type.ts': PAGE_TS.replace(
        "import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'",
        "import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'\nimport { shortText } from '../../components/data-types/shortText.type.ts'",
      ).replace(
        "body: { type: richtext, name: 'Body' },",
        "body: { type: richtext, name: 'Body' },\n        subtitle: { type: shortText, name: 'Subtitle' },",
      ),
      'components/data-types/shortText.type.ts': SHORT_TEXT.replace(
        'multiple: false },',
        'multiple: [ },',
      ),
    })
    const raw = problemsIn(dir)
    expect(raw.some((p) => p.message.includes('"shortText"'))).toBe(true)
    const located = locateProblems(raw, dir)
    expect(located).toHaveLength(1)
    expect(located[0]).toMatchObject({ file: 'components/data-types/shortText.type.ts', line: 7 })
    expect(located[0]?.definition).toBeUndefined()
    expect(describeLocated(located[0] as never)).toStartWith(
      'components/data-types/shortText.type.ts, line 7: not a definition: ',
    )
  })

  test('a check that names a file by its alias still finds the definition', () => {
    const dir = site('by-alias', {
      'components/workflows/sign-off.ts': `import { workflow } from '@crombolo/crombolo/schema'\n\nexport const signOff = workflow({ name: 'Sign off' })\n`,
    })
    const [out] = problemsOf(
      [{ file: 'components/workflows/signOff', path: '', message: 'is covered already' }],
      dir,
    )
    expect(out?.definition).toEqual({ kind: 'workflow', alias: 'signOff', name: 'Sign off' })
    expect(out?.file).toBe('components/workflows/sign-off.ts')
    expect(out?.text).toBe(
      'The workflow "Sign off": is covered already (`crombolo workflows update signOff`)',
    )
  })

  test('a definition checked before its file is written is named all the same', () => {
    const [out] = problemsOf(
      [{ file: 'components/workflows/signOff', path: 'workflow.name', message: 'is required' }],
      join(root, 'nowhere'),
    )
    expect(out?.text).toBe(
      'The workflow "signOff": is required (`crombolo workflows update signOff`)',
    )
    expect(out?.file).toBe('components/workflows/signOff')
  })
})

describe('the commands, in the site’s own terms', () => {
  let site: string
  const env = () => ({
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(site, 'media'),
    CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
    CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  })
  const cli = (...args: string[]) => {
    const proc = commandLive(args, { cwd: site, env: env() })
    return { code: proc.code, out: proc.out + proc.err }
  }
  const ok = (...args: string[]) => {
    const run = cli(...args)
    expect(run.code, run.out).toBe(0)
    return run
  }
  const pageFile = () => join(site, 'components/content-types/contentPage.type.ts')

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'site-terms-cli-'))
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': PAGE_TS,
      'tsconfig.json':
        '{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "@crombolo/crombolo" } }\n',
    })
    ok('types', 'sync')
  }, 120_000)
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('a hand edit is applied like a command’s, and the commands then work on it', () => {
    writeFileSync(
      pageFile(),
      PAGE_TS.replace('pageType, richtext,', 'pageType, richtext, textarea,').replace(
        "body: { type: richtext, name: 'Body' },",
        "body: { type: richtext, name: 'Body' },\n        summary: { type: textarea, name: 'Summary' },",
      ),
    )
    ok('types', 'sync')
    ok('types', 'property', 'update', 'contentPage', 'summary', '--name', 'Short summary')
    expect(readFileSync(pageFile(), 'utf8')).toContain("name: 'Short summary'")
    const shown = JSON.parse(ok('types', 'show', 'contentPage', '-o', 'json').out)
    expect(JSON.stringify(shown)).toContain('Short summary')
  }, 30_000)

  test('a problem in a file that reads is said in the site’s terms, and -o json keeps its file and line', () => {
    const before = readFileSync(pageFile(), 'utf8')
    writeFileSync(pageFile(), before.replace('type: richtext,', 'type: nothing,'))
    const said = 'The content type "Content page", its property "body": `nothing` is not imported'
    try {
      const text = cli('types', 'check')
      expect(text.code).toBe(OUTCOMES.problems_found.code)
      expect(text.out).toContain(said)
      const json = JSON.parse(cli('types', 'check', '-o', 'json').out)
      expect(json.problems[0]).toMatchObject({
        file: 'components/content-types/contentPage.type.ts',
        line: 11,
      })
      // A refusal prints the same words, never an object
      const refused = cli('types', 'property', 'update', 'contentPage', 'title', '--name', 'T')
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.out).toContain(said)
      expect(refused.out).not.toContain('[object Object]')
    } finally {
      writeFileSync(pageFile(), before)
    }
  }, 30_000)

  test('a file that does not read is named by its file and line', () => {
    const before = readFileSync(pageFile(), 'utf8')
    writeFileSync(pageFile(), `${before}oops =\n`)
    try {
      const run = cli('types', 'check')
      expect(run.out).toContain(
        'components/content-types/contentPage.type.ts, line 17: not a definition',
      )
    } finally {
      writeFileSync(pageFile(), before)
    }
  }, 30_000)

  test('what new definitions say: what was added, not the file written', () => {
    const made = ok('types', 'new', 'data-type', 'shortText', '--editor', 'textstring')
    expect(made.out).toContain('added    the data type "Short Text"')
    expect(made.out).not.toContain('schema/')
    ok('types', 'new', 'enquiry', '--kind', 'form')
    ok('forms', 'new', 'contact', '--type', 'enquiry', '--name', 'Contact us')
    expect(ok('languages', 'list').out).toContain('The site is in English (en-US) only.')
  }, 60_000)

  test('site show: what the site is, each line with the command that shows more', () => {
    const text = ok('site', 'show').out
    expect(text).toContain('English (en-US) only')
    expect(text).toContain('the top-level page is left out')
    expect(text).toContain('`crombolo types list`')
    expect(text).toContain('contact "Contact us"')
    expect(text).toContain('`crombolo status`')
    expect(text).not.toContain('schema/')
    const json = JSON.parse(ok('site', 'show', '-o', 'json').out)
    expect(json.types.content).toBe(1)
    expect(json.types.data).toBe(1)
    expect(json.forms).toEqual([{ alias: 'contact', name: 'Contact us' }])
    expect(json.urls).toEqual({ hideTopLevel: true })
    expect(ok('status').out).toContain('`crombolo site show`')
  }, 30_000)

  test('a bundle build raises the version once when the definitions changed under it', () => {
    const schemaFile = join(site, 'schema/schema.ts')
    const before = /version: '(.*?)'/.exec(readFileSync(schemaFile, 'utf8'))?.[1] as string
    const after = nextMinor(before)
    writeFileSync(
      pageFile(),
      readFileSync(pageFile(), 'utf8').replace("name: 'Short summary'", "name: 'Summary'"),
    )
    const first = ok('site', 'build', '.', '--out', join(site, 'out-1'))
    expect(first.out).toContain(`version  ${before} → ${after}`)
    expect(readFileSync(schemaFile, 'utf8')).toContain(`version: '${after}'`)
    // Nothing changed since that was applied: no second step
    const again = ok('site', 'build', '.', '--out', join(site, 'out-2'))
    expect(again.out).not.toContain('version  ')
    expect(readFileSync(schemaFile, 'utf8')).toContain(`version: '${after}'`)
  }, 60_000)
})

describe('the version, raised when the site is shipped', () => {
  test('a minor step', () => {
    expect(nextMinor('1.0.0')).toBe('1.1.0')
    expect(nextMinor('1.4.7')).toBe('1.5.0')
    expect(nextMinor('2')).toBe('2.1')
  })
})

describe('crombolo init', () => {
  let root: string
  beforeAll(() => {
    root = mkdtempSync(join(process.cwd(), 'output', 'site-terms-init-'))
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const init = (dir: string, ...args: string[]) => {
    mkdirSync(join(root, dir))
    const proc = commandLive(['init', ...args], { cwd: join(root, dir) })
    expect(proc.code, proc.err).toBe(0)
    return proc.out
  }

  test('a plain init says it gave the site a welcome page, and what to run', () => {
    const out = init('plain', '--name', 'Riverside Bakery')
    expect(out).toContain(
      'A site called "Riverside Bakery", on SQLite, with a Content Page type and a welcome page.',
    )
    expect(out).toContain('crombolo install')
    expect(out).toContain('crombolo start')
    expect(out).toContain('applies content/ on the first start')
    expect(existsSync(join(root, 'plain', 'content', 'pages', 'home.ts'))).toBe(true)
    expect(existsSync(join(root, 'plain', 'content', 'media', 'crombolo-logo.png'))).toBe(true)
  })

  test('--empty says what it set up and leads with commands, naming schema/ once', () => {
    const out = init('empty', '--name', 'Riverside Bakery', '--empty')
    const content = readdirSync(join(root, 'empty', 'content'), { recursive: true }) as string[]
    expect(content.filter((path) => path.includes('.') && !path.endsWith('.gitkeep'))).toEqual([])
    expect(out).toContain('A site called "Riverside Bakery", on SQLite.')
    expect(out).toContain('crombolo types new content-type contentPage')
    expect(out).toContain('crombolo content new /Home --type contentPage')
    expect(out).not.toContain('created  ')
    expect(out.match(/schema\//g)).toHaveLength(1)
    expect(out).not.toContain('schema.ts')
  })

  test('--verbose lists the files', () => {
    const out = init('verbose', '--verbose')
    expect(out).toContain('created  schema/schema.ts')
    expect(out).toContain('A site called "My Site"')
  })
})
