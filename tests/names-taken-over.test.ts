/** A type, a field or a data type that takes the name another leaves in the same change (story 1251). */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { templateKeyFor } from '@crombolo/core'
import { ContentTypeRepository, DataTypeRepository, type Db, seedContent } from '@crombolo/data'
import { loadSchemaDirectory, syncSchema } from '@crombolo/schema'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'
import { closeTypeSites, KINDS, madeKey, PAGE, typeSite } from './support/type-site.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  await closeTypeSites()
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const FROM = "from '@crombolo/crombolo/schema'"
const defined = (make: string, alias: string) => `import { ${make}, textstring } ${FROM}

export const ${alias} = ${make}({
  name: '${alias}',
  properties: { ${alias}Words: { type: textstring, name: 'Words' } },
})
`
const template = (alias: string) => `export default () => <p>The template of ${alias}</p>\n`
const MEDIA = KINDS.find(({ what }) => what === 'media') ?? PAGE
const MAKES = [
  ['page', 'pageType', PAGE],
  ['form', 'formType', PAGE],
  ['block', 'blockType', PAGE],
  ['media', 'mediaType', MEDIA],
] as const

/** A site of the types `first` and `last` of a kind, and what is done to them in a workspace. */
async function site(make: (typeof MAKES)[number][1], kind: (typeof MAKES)[number][2]) {
  const s = await typeSite((root) => {
    const files = Object.fromEntries(
      ['first', 'last'].flatMap((alias) => [
        [`${kind.dir}/${alias}.type.ts`, defined(make, alias)],
        ...(make === 'pageType' ? [[`${kind.dir}/${alias}.tsx`, template(alias)]] : []),
      ]),
    )
    writeFiles(root, files)
    return {}
  })
  const said = async <T>(response: Response, status = 200) => {
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (text ? JSON.parse(text) : undefined) as T
  }
  const { key: w } = await said<{ key: string }>(
    await s.send('POST', WORKSPACES, { name: 'One' }),
    201,
  )
  const types = new ContentTypeRepository(s.db, { kind: kind.store })
  const keys = new Map<string, string>()
  for (const alias of ['first', 'last'])
    keys.set(alias, (await types.byAlias(alias))?.key as string)
  const keyOf = (alias: string) => keys.get(alias) as string
  const rename = async (was: string, alias: string) => {
    const path = `${kind.path}/${keyOf(was)}`
    const model = await said<object>(await s.send('GET', path, undefined, w))
    await said(await s.send('PUT', path, { ...model, alias }, w))
  }
  const publish = async () => {
    const { toAccept } = await said<{ toAccept: Array<{ id: string }> }>(
      await s.send('GET', `${WORKSPACES}/${w}/publish`),
    )
    const accept = toAccept.map(({ id }) => id)
    await said(await s.send('POST', `${WORKSPACES}/${w}/publish`, { accept }))
  }
  /** Each type of Main's of these names: its key and its first field, and its template. */
  const now = async (...aliases: string[]) => {
    const files = s.files()
    const out: Record<string, unknown> = {}
    for (const alias of aliases) {
      const type = await types.byAlias(alias)
      const said = files[`${kind.dir}/${alias}.tsx`]?.match(/template of (\w+)/)?.[1]
      out[alias] = type
        ? [type.key, type.properties[0]?.alias, ...(said ? [said] : [])]
        : 'not there'
    }
    return out
  }
  /** What a type that began as `alias` has, whatever it is called. */
  const own = (alias: string) => [
    keyOf(alias),
    `${alias}Words`,
    ...(make === 'pageType' ? [alias] : []),
  ]
  return { ...s, w, said, keyOf, rename, publish, now, own }
}

describe(`a type takes the name another leaves (${dialectUnderTest})`, () => {
  for (const [what, make, kind] of MAKES)
    for (const [one, other, later] of [
      ['first', 'last', 'zulu'],
      ['last', 'first', 'alpha'],
    ] as const) {
      test(`a ${what} type made under the old name of ${one}, now ${later}`, async () => {
        const s = await site(make, kind)
        await s.rename(one, later)
        const more = make === 'blockType' ? { isElement: true } : {}
        const made = await s.make(kind, one, more, s.w)
        expect(made.status, await made.clone().text()).toBe(201)
        await s.publish()
        expect(await s.now(later, one)).toEqual({
          [later]: s.own(one),
          [one]: [madeKey(made), undefined],
        })
        expect(s.problems()).toEqual([])
      })

      test(`the ${what} type ${one} renamed to ${other}, which is deleted`, async () => {
        const s = await site(make, kind)
        await s.said(await s.send('DELETE', `${kind.path}/${s.keyOf(other)}`, undefined, s.w))
        if (make === 'pageType') {
          // The deleted type's template is there still, and nothing writes over it.
          const path = `${kind.path}/${s.keyOf(one)}`
          const model = await s.said<object>(await s.send('GET', path, undefined, s.w))
          const refused = await s.send('PUT', path, { ...model, alias: other }, s.w)
          expect(refused.status).toBe(409)
          expect(await refused.text()).toContain(`There is already a template named \\"${other}\\"`)
          await s.said(await s.send('DELETE', `template/${templateKeyFor(other)}`, undefined, s.w))
        }
        await s.rename(one, other)
        await s.publish()
        expect(await s.now(other, one)).toEqual({ [other]: s.own(one), [one]: 'not there' })
        expect(s.problems()).toEqual([])
      })

      test(`the ${what} types ${one} and ${other} change names, by ${later}`, async () => {
        const s = await site(make, kind)
        await s.rename(one, later)
        await s.rename(other, one)
        await s.rename(one, other)
        await s.publish()
        expect(await s.now(one, other)).toEqual({ [one]: s.own(other), [other]: s.own(one) })
        expect(s.problems()).toEqual([])
      })
    }
})

const KEYS = [1, 2, 3].map((n) => `0b1c8e3a-1251-4a5b-9c1d-00000000125${n}`)
/** Its name for each key: a definition's, or a field's of the one type. */
type Named = Record<string, number>

/** A site synced from files that name the keys one way, then another. */
async function synced(filesOf: (named: Named) => Record<string, string>, ...steps: Named[]) {
  const db = await migratedDb()
  open.push(db)
  await seedContent(db)
  for (const [n, named] of steps.entries()) {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-names-'))
    dirs.push(root)
    const version = `1.${n}.0`
    writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...filesOf(named) })
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    expect(loaded.problems).toEqual([])
    const report = await syncSchema(
      db,
      loaded,
      { nodeId: 'a', version, revision: '1' },
      { mode: 'production' },
    )
    expect(report.action, report.reason).toBe('applied')
    expect(report.assignedKeys).toEqual([])
  }
  return db
}

const STEPS: ReadonlyArray<[string, Named, Named]> = [
  ['a new one under the old name', { bravo: 0 }, { alpha: 0, bravo: 1 }],
  ['a new one under the old name, first', { alpha: 0 }, { alpha: 1, bravo: 0 }],
  ['one renamed to a removed one’s', { alpha: 0, bravo: 1 }, { alpha: 1 }],
  ['one renamed to a removed one’s, last', { alpha: 0, bravo: 1 }, { bravo: 0 }],
  ['two that change names', { alpha: 0, bravo: 1 }, { alpha: 1, bravo: 0 }],
  [
    'three that change names round',
    { alpha: 0, bravo: 1, charlie: 2 },
    { alpha: 1, bravo: 2, charlie: 0 },
  ],
]
const named = (rows: ReadonlyArray<{ alias?: string | null | undefined; key: string }>) =>
  Object.fromEntries(
    rows.flatMap(({ alias, key }) => {
      const n = KEYS.indexOf(key.toLowerCase())
      return alias && n >= 0 ? [[alias, n]] : []
    }),
  )

describe(`names in one sync of the files (${dialectUnderTest})`, () => {
  test.each(STEPS)('types: %s', async (_, before, after) => {
    const db = await synced(
      (all) =>
        Object.fromEntries(
          Object.entries(all).map(([alias, n]) => [
            `components/content-types/${alias}.type.ts`,
            `import { pageType } ${FROM}\n\nexport const ${alias} = pageType({ key: '${KEYS[n]}', name: 'A' })\n`,
          ]),
        ),
      before,
      after,
    )
    expect(named(await new ContentTypeRepository(db).all())).toEqual(after)
  })

  test.each(STEPS)('types of two kinds: %s', async (_, before, after) => {
    const db = await synced(
      (all) =>
        Object.fromEntries(
          Object.entries(all).map(([alias, n]) => {
            const kind = n === 0 ? 'page' : 'media'
            return [
              `components/${n === 0 ? 'content' : 'media'}-types/${alias}.type.ts`,
              `import { ${kind}Type } ${FROM}\n\nexport const ${alias} = ${kind}Type({ key: '${KEYS[n]}', name: 'A' })\n`,
            ]
          }),
        ),
      before,
      after,
    )
    const [pages, media] = [
      await new ContentTypeRepository(db).all(),
      await new ContentTypeRepository(db, { kind: 'media' }).all(),
    ]
    expect(named([...pages, ...media])).toEqual(after)
  })

  test.each(STEPS)('fields: %s', async (_, before, after) => {
    const db = await synced(
      (all) => ({
        'components/content-types/article.type.ts': `import { pageType, textstring } ${FROM}

export const article = pageType({
  name: 'Article',
  properties: {
${Object.entries(all)
  .map(([alias, n]) => `    ${alias}: { key: '${KEYS[n]}', type: textstring, name: 'A' },`)
  .join('\n')}
  },
})
`,
      }),
      before,
      after,
    )
    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(named(type?.properties ?? [])).toEqual(after)
  })

  test.each(STEPS)('data types: %s', async (_, before, after) => {
    const db = await synced(
      (all) =>
        Object.fromEntries(
          Object.entries(all).map(([alias, n]) => [
            `components/data-types/${alias}.type.ts`,
            `import { dataType } ${FROM}

export const ${alias} = dataType({
  key: '${KEYS[n]}',
  name: 'Of ${n}',
  editor: 'Umbraco.TextBox',
  editorUi: 'Umb.PropertyEditorUi.TextBox',
})
`,
          ]),
        ),
      before,
      after,
    )
    const all = await new DataTypeRepository(db).all()
    expect(named(all)).toEqual(after)
    for (const [alias, n] of Object.entries(after))
      expect(all.find((one) => one.alias === alias)?.name).toBe(`Of ${n}`)
  })
})
