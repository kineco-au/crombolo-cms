/**
 * Story 976: a required field renamed, or made required with a default, can be released: the check
 * finds what each page has under the name it has now, in the languages the page is in.
 */
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  cromboloPlan,
  type Db,
  DocumentRepository,
  migrate,
  type NodeSchemaState,
  seedContent,
} from '@crombolo/data'
import {
  loadSchemaDirectory,
  registerConverter,
  runCheck,
  runFix,
  runUpgrade,
} from '@crombolo/schema'
import { canConnect, dialectUnderTest, freshDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const S1: NodeSchemaState = { version: '1.0.0', revision: '1' }
const S2: NodeSchemaState = { version: '1.1.0', revision: '2' }
const K = (n: number) => `0b1c8e3a-9760-4a5b-9c1d-${String(n).padStart(12, '0')}`
const OPTIONS = {
  mode: 'production' as const,
  componentAliases: new Set(['article']),
  migrations: [],
  by: 'cli',
}

interface Field {
  alias: string
  key: number
  is?: string
  type?: string
}

const article = (
  fields: readonly Field[],
) => `import { pageType, richtext, textarea, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  key: '${K(1)}',
  name: 'Article',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
${fields
  .map(
    ({ alias, key, type = 'textarea', is = '' }) =>
      `    ${alias}: { key: '${K(key)}', type: ${type}, name: '${alias}'${is ? `, ${is}` : ''} },`,
  )
  .join('\n')}
  },
})
`

const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })

export const deDE = language({ iso: 'de-DE', name: 'German' })
`

function release(version: string, fields: readonly Field[]) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'required-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': schemaTs(version),
    'schema/languages.ts': LANGUAGES,
    'components/content-types/article.type.ts': article(fields),
  })
  return loadSchemaDirectory(join(root, 'schema'))
}

interface Page {
  name: string
  /** What it has of the field in each of its languages, or of one every language shares. */
  text: Record<string, string | null>
  shared?: string
}

/** A site at 1.0.0 with these pages, and what the next release does to it. */
async function site(before: readonly Field[], pages: readonly Page[], after: readonly Field[]) {
  const db = await freshDb()
  open.push(db)
  await migrate(db, cromboloPlan)
  await seedContent(db)
  const first = await runUpgrade(
    db,
    release('1.0.0', before),
    { nodeId: 'cli', ...S1 },
    { ...OPTIONS, policy: 'strict' },
  )
  expect(first.action).toBe('upgraded')
  const old = new DocumentRepository(db, { nodeState: S1 })
  const contentTypeKey = (await new ContentTypeRepository(db).byAlias('article'))?.key as string
  const alias = before[0]?.alias as string
  const keys = new Map<string, string>()
  for (const { name, text, shared } of pages) {
    const cultures = Object.keys(text)
    const made = await old.create({
      key: crypto.randomUUID(),
      contentTypeKey,
      parentKey: null,
      componentKey: null,
      variants: cultures.map((culture) => ({ culture, segment: null, name: `${name} ${culture}` })),
      values: [
        ...Object.entries(text).flatMap(([culture, value]) =>
          value === null ? [] : [{ alias, culture, segment: null, value }],
        ),
        ...(shared ? [{ alias, culture: null, segment: null, value: shared }] : []),
      ],
    })
    await old.publish(made.key, cultures)
    keys.set(name, made.key)
  }
  const next = release('1.1.0', after)
  const node = { nodeId: 'cli', ...S2 }
  return {
    db,
    old,
    check: () => runCheck(db, next, node, OPTIONS),
    fix: () => runFix(db, next, node, OPTIONS),
    upgrade: () => runUpgrade(db, next, node, { ...OPTIONS, policy: 'strict' }),
    /** What a page has once released: each field with its language and text. */
    async has(name: string, state = S2) {
      const doc = await new DocumentRepository(db, { nodeState: state }).byKey(
        keys.get(name) as string,
      )
      return (doc?.values ?? [])
        .filter((v) => v.value !== null && v.value !== '')
        .map(
          (v) =>
            `${v.alias} ${v.culture ?? 'shared'}: ${
              typeof v.value === 'object' ? (v.value as { markup?: string }).markup : v.value
            }`,
        )
        .sort()
    },
  }
}

const told = (check: { outstanding: ReadonlyArray<{ message: string }> }) =>
  check.outstanding.map((f) => f.message)

const EN: Page = { name: 'Home', text: { 'en-US': null }, shared: 'Welcome' }

describe(`a required field is released (${dialectUnderTest}, story 976)`, () => {
  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`cannot connect to ${dialectUnderTest}`)
  })

  for (const [what, is] of [
    ['without a default', 'mandatory: true'],
    ['with a default', "mandatory: true, default: 'Not this'"],
  ] as const) {
    test(`one renamed, ${what}, keeps its values`, async () => {
      const { check, upgrade, has } = await site(
        [{ alias: 'summary', key: 3, is }],
        [EN],
        [{ alias: 'intro', key: 3, is }],
      )
      expect(told(await check())).toEqual([])
      expect((await upgrade()).action).toBe('upgraded')
      expect(await has('Home')).toEqual(['intro shared: Welcome'])
    })

    test(`one renamed, ${what}, goes through after the fix too`, async () => {
      const { fix, upgrade, has } = await site(
        [{ alias: 'summary', key: 3, is }],
        [EN],
        [{ alias: 'intro', key: 3, is }],
      )
      const fixed = await fix()
      expect(fixed.applied).toEqual([])
      expect(told(fixed.check)).toEqual([])
      expect((await upgrade()).action).toBe('upgraded')
      expect(await has('Home')).toEqual(['intro shared: Welcome'])
    })
  }

  test('one renamed and made required at once: only a page with nothing in it gets the default', async () => {
    const { check, fix, upgrade, has } = await site(
      [{ alias: 'summary', key: 3 }],
      [EN, { name: 'Empty', text: { 'en-US': null } }],
      [{ alias: 'intro', key: 3, is: "mandatory: true, default: 'To follow'" }],
    )
    expect(told(await check())).toEqual([
      '"intro" is required and 1 value(s) will be filled with its default',
    ])
    const fixed = await fix()
    // The servers still running go on publishing pages without it until the release.
    expect(fixed.sync.deferred).toContain('article.intro (mandatory)')
    expect(told(fixed.check)).toEqual([])
    expect((await upgrade()).action).toBe('upgraded')
    expect(await has('Home')).toEqual(['intro shared: Welcome'])
    expect(await has('Empty')).toEqual(['intro shared: To follow'])
  })

  test('two required fields that swap names keep each its own text', async () => {
    const is = 'mandatory: true'
    const { check, upgrade, has } = await site(
      [
        { alias: 'summary', key: 3 },
        { alias: 'intro', key: 4 },
      ],
      [EN],
      [
        { alias: 'intro', key: 3, is },
        { alias: 'summary', key: 4 },
      ],
    )
    expect(told(await check())).toEqual([])
    expect((await upgrade()).action).toBe('upgraded')
    expect(await has('Home')).toEqual(['intro shared: Welcome'])
  })

  test('one renamed and given another editor has its text converted', async () => {
    registerConverter({
      from: 'Umbraco.TextBox',
      to: 'Umbraco.RichText',
      convert: (value) => `<p>${String(value)}</p>`,
    })
    const is = 'mandatory: true'
    const { check, fix, upgrade, has } = await site(
      [{ alias: 'summary', key: 3, is, type: 'textstring' }],
      [EN],
      [{ alias: 'intro', key: 3, is, type: 'richtext' }],
    )
    expect(told(await check())).toEqual([
      '"intro": 1 value(s) convert from Umbraco.TextBox to Umbraco.RichText',
    ])
    const fixed = await fix()
    expect(fixed.sync.deferred).toContain('article.intro')
    expect(told(fixed.check)).toEqual([])
    expect((await upgrade()).action).toBe('upgraded')
    expect(await has('Home')).toEqual(['intro shared: <p>Welcome</p>'])
  })

  const BY_LANGUAGE: Page[] = [
    { name: 'Both', text: { 'en-US': 'Hello', 'fr-FR': null } },
    { name: 'One', text: { 'en-US': null } },
    { name: 'Full', text: { 'en-US': 'Yes', 'fr-FR': 'Oui' } },
  ]
  const VARIES = 'variesByCulture: true'

  test('one that varies by language, made required with a default, fills what each page lacks', async () => {
    const { check, fix, upgrade, has } = await site(
      [{ alias: 'summary', key: 3, is: VARIES }],
      BY_LANGUAGE,
      [{ alias: 'summary', key: 3, is: `${VARIES}, mandatory: true, default: 'To follow'` }],
    )
    expect(told(await check())).toEqual([
      '"summary" is required and 2 value(s) will be filled with its default',
    ])
    const fixed = await fix()
    expect(fixed.applied).toEqual(['default:article.summary'])
    expect(told(fixed.check)).toEqual([])
    expect((await fix()).applied).toEqual([])
    const upgraded = await upgrade()
    expect(upgraded.action).toBe('upgraded')
    expect(upgraded.check.findings).toEqual([])
    expect(await has('Both')).toEqual(['summary en-US: Hello', 'summary fr-FR: To follow'])
    expect(await has('One')).toEqual(['summary en-US: To follow'])
    expect(await has('Full')).toEqual(['summary en-US: Yes', 'summary fr-FR: Oui'])
  })

  test('without a default, only the languages a page has are asked for', async () => {
    const { check } = await site([{ alias: 'summary', key: 3, is: VARIES }], BY_LANGUAGE, [
      { alias: 'summary', key: 3, is: `${VARIES}, mandatory: true` },
    ])
    const missing = (await check()).outstanding
    expect(missing.map((f) => `${f.subjectName}: ${f.culture}`).sort()).toEqual([
      'Both en-US: fr-FR',
      'One en-US: en-US',
    ])
  })

  test('one new and by language is filled in each language a page has', async () => {
    const { fix, upgrade, has } = await site(
      [{ alias: 'summary', key: 3, is: VARIES }],
      BY_LANGUAGE,
      [
        { alias: 'summary', key: 3, is: VARIES },
        { alias: 'intro', key: 4, is: `${VARIES}, mandatory: true, default: 'New'` },
      ],
    )
    expect(told((await fix()).check)).toEqual([])
    expect((await upgrade()).action).toBe('upgraded')
    expect(await has('Both')).toEqual([
      'intro en-US: New',
      'intro fr-FR: New',
      'summary en-US: Hello',
    ])
    expect(await has('One')).toEqual(['intro en-US: New'])
  })

  test('one that starts to vary by language as it is made required is filled once and carried', async () => {
    const { fix, upgrade, has } = await site(
      [{ alias: 'summary', key: 3 }],
      [EN, { name: 'Both', text: { 'en-US': null, 'fr-FR': null } }],
      [{ alias: 'summary', key: 3, is: `${VARIES}, mandatory: true, default: 'To follow'` }],
    )
    const fixed = await fix()
    expect(told(fixed.check)).toEqual([])
    expect(await has('Both', S1)).toEqual(['summary shared: To follow'])
    expect((await upgrade()).action).toBe('upgraded')
    expect(await has('Home')).toEqual(['summary en-US: Welcome'])
    expect(await has('Both')).toEqual(['summary en-US: To follow', 'summary fr-FR: To follow'])
  })
})
