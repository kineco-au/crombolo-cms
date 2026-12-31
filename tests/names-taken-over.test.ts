/** A type, a field or a data type that takes the name another leaves in the same change (story 1251). */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, DataTypeRepository, type Db, seedContent } from '@crombolo/data'
import { loadSchemaDirectory, type SyncOptions, syncSchema } from '@crombolo/schema'
import { namesTaken } from '../packages/schema/src/names-taken.ts'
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
  name: '${alias}',${make === 'pageType' ? '\n  allowAtRoot: true,' : ''}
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
        if (make === 'pageType') {
          const itsTemplate = typeTemplateKey(s.keyOf(other))
          await s.said(await s.send('DELETE', `template/${itsTemplate}`, undefined, s.w))
        }
        await s.said(await s.send('DELETE', `${kind.path}/${s.keyOf(other)}`, undefined, s.w))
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

  test('the pages of two that change names stay with their types, and an undo gives the names back', async () => {
    const s = await site('pageType', PAGE)
    const pages: Array<[string, string]> = []
    for (const alias of ['first', 'last']) {
      const id = crypto.randomUUID()
      const body = {
        id,
        documentType: { id: s.keyOf(alias) },
        parent: null,
        template: null,
        values: [{ alias: `${alias}Words`, culture: null, segment: null, value: alias }],
        variants: [{ culture: null, segment: null, name: alias }],
      }
      await s.said(await s.send('POST', 'document', body), 201)
      pages.push([alias, id])
    }
    const kept = async () => {
      for (const [alias, id] of pages) {
        const page = await s.said<{
          documentType: { id: string }
          values: Array<{ alias: string; value: unknown }>
        }>(await s.send('GET', `document/${id}`))
        expect(page.documentType.id).toBe(s.keyOf(alias))
        expect(page.values).toMatchObject([{ alias: `${alias}Words`, value: alias }])
      }
    }
    await s.rename('first', 'zulu')
    await s.rename('last', 'first')
    await s.rename('first', 'last')
    await s.publish()
    expect(await s.now('first', 'last')).toEqual({ first: s.own('last'), last: s.own('first') })
    await kept()
    const changes = `${BACKOFFICE}/crombolo/api/changes`
    const { items } = await s.said<{ items: Array<{ id: string }> }>(await s.send('GET', changes))
    await s.said(await s.send('POST', `${changes}/${items[0]?.id}/revert`, {}))
    expect(await s.now('first', 'last')).toEqual({ first: s.own('first'), last: s.own('last') })
    await kept()
  })

  test('a page keeps its values as two fields change names, and as that is undone', async () => {
    const s = await typeSite((root) => {
      writeFiles(root, {
        [`${PAGE.dir}/article.type.ts`]: `import { pageType, textstring } ${FROM}

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },
  },
})
`,
      })
      return {}
    })
    const said = async <T>(response: Response, status = 200) => {
      const text = await response.text()
      expect(response.status, text).toBe(status)
      return (text ? JSON.parse(text) : undefined) as T
    }
    const type = (await new ContentTypeRepository(s.db).byAlias('article'))?.key as string
    const id = crypto.randomUUID()
    const values = ['title', 'summary'].map((alias) => ({
      alias,
      culture: null,
      segment: null,
      value: `The ${alias}`,
    }))
    const variants = [{ culture: null, segment: null, name: 'One' }]
    const body = { id, documentType: { id: type }, parent: null, template: null, values, variants }
    await said(await s.send('POST', 'document', body), 201)
    const held = async () => {
      const page = await said<{ values: Array<{ alias: string; value: unknown }> }>(
        await s.send('GET', `document/${id}`),
      )
      return Object.fromEntries(page.values.map(({ alias, value }) => [alias, value]))
    }
    const { key: w } = await said<{ key: string }>(
      await s.send('POST', WORKSPACES, { name: 'One' }),
      201,
    )
    const path = `${PAGE.path}/${type}`
    const model = await said<{ properties: Array<{ alias: string }> }>(
      await s.send('GET', path, undefined, w),
    )
    const properties = model.properties.map((p) => ({
      ...p,
      alias: p.alias === 'title' ? 'summary' : 'title',
    }))
    await said(await s.send('PUT', path, { ...model, properties }, w))
    const accept = ['property-renamed', 'property-retired']
    await said(await s.send('POST', `${WORKSPACES}/${w}/publish`, { accept }))
    expect(await held()).toEqual({ summary: 'The title', title: 'The summary' })
    const changes = `${BACKOFFICE}/crombolo/api/changes`
    const { items } = await said<{ items: Array<{ id: string }> }>(await s.send('GET', changes))
    await said(await s.send('POST', `${changes}/${items[0]?.id}/revert`, {}))
    expect(await held()).toEqual({ title: 'The title', summary: 'The summary' })
  })

  for (const where of ['Main', 'a workspace'] as const)
    test(`a template a deleted type left is not written over in ${where}`, async () => {
      const s = await site('pageType', PAGE)
      const at = where === 'Main' ? undefined : s.w
      const { files } = await s.kept()
      const path = (alias: string) => `${PAGE.path}/${s.keyOf(alias)}`
      await s.said(await s.send('DELETE', path('last'), undefined, at))
      const model = await s.said<object>(await s.send('GET', path('first'), undefined, at))
      const refused = await s.send('PUT', path('first'), { ...model, alias: 'last' }, at)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('there is already a template named \\"last\\"')
      const left = (await s.kept()).files
      expect(left[`${PAGE.dir}/last.tsx`]).toBe(files[`${PAGE.dir}/last.tsx`] as string)
      expect(left[`${PAGE.dir}/first.type.ts`]).toBe(files[`${PAGE.dir}/first.type.ts`] as string)
    })
})

const KEYS = [1, 2, 3].map((n) => `0b1c8e3a-1251-4a5b-9c1d-00000000125${n}`)
/** Its name for each key: a definition's, or a field's of the one type. */
type Named = Record<string, number>

/** A site synced from files that name the keys one way, then another. */
async function fromFiles<N>(filesOf: (named: N) => Record<string, string>) {
  const db = await migratedDb()
  open.push(db)
  await seedContent(db)
  let n = 0
  const sync = (named: N, options: Partial<SyncOptions> = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-names-'))
    dirs.push(root)
    const version = `1.${n++}.0`
    writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...filesOf(named) })
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    expect(loaded.problems).toEqual([])
    const node = { nodeId: 'a', version, revision: '1' }
    return syncSchema(db, loaded, node, { mode: 'production', ...options })
  }
  return { db, sync }
}
async function synced(filesOf: (named: Named) => Record<string, string>, ...steps: Named[]) {
  const { db, sync } = await fromFiles(filesOf)
  for (const named of steps) {
    const report = await sync(named)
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

test.each(STEPS)('which types let go of a name: %s', (_, before, after) => {
  const at = (all: Named) =>
    Object.entries(all).map(([alias, n]) => ({ alias, key: KEYS[n] as string }))
  const { going, yielding } = namesTaken(at(before), at(after))
  const kept = new Set(Object.values(after))
  const taken = Object.entries(before).filter(([alias, n]) => alias in after && after[alias] !== n)
  expect(named(going.map(({ type }) => type))).toEqual(
    Object.fromEntries(taken.filter(([, n]) => !kept.has(n))),
  )
  expect(named(yielding)).toEqual(Object.fromEntries(taken.filter(([, n]) => kept.has(n))))
})

test('one that goes may join what takes its name, unless that leaves another name for it', () => {
  const [a, b] = KEYS as [string, string]
  const joins = (...before: Array<{ alias: string; key: string }>) =>
    namesTaken(before, [{ alias: 'alpha', key: b }]).going.map((one) => [one.by, one.joins])
  expect(joins({ alias: 'alpha', key: a })).toEqual([[b, true]])
  expect(joins({ alias: 'alpha', key: a }, { alias: 'alpha', key: b })).toEqual([[b, true]])
  expect(joins({ alias: 'alpha', key: a }, { alias: 'bravo', key: b })).toEqual([[b, false]])
})

const pageTypes = (all: Named) =>
  Object.fromEntries(
    Object.entries(all).map(([alias, n]) => [
      `components/content-types/${alias}.type.ts`,
      `import { pageType } ${FROM}\n\nexport const ${alias} = pageType({ key: '${KEYS[n]}', name: 'A' })\n`,
    ]),
  )

describe(`names in one sync of the files (${dialectUnderTest})`, () => {
  test.each(STEPS)('types: %s', async (_, before, after) => {
    const db = await synced(pageTypes, before, after)
    expect(named(await new ContentTypeRepository(db).all())).toEqual(after)
  })

  test('prepared ahead of a cut-over, a type is not taken away for its name', async () => {
    const { db, sync } = await fromFiles(pageTypes)
    await sync({ alpha: 0, bravo: 1 })
    const refused = await sync({ alpha: 1 }, { status: 'prepared' })
    expect(refused.action).toBe('refused')
    expect(refused.reason).toContain('"alpha" is a content type on the site and another type')
    const all = async () => named(await new ContentTypeRepository(db).all())
    expect(await all()).toEqual({ alpha: 0, bravo: 1 })
    const prepared = await sync({ alpha: 1, bravo: 0 }, { status: 'prepared' })
    expect(prepared.action, prepared.reason).toBe('applied')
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

/** Files that state no key, changed to ones that state those the site has, and put back as they were. */
const UNDONE: ReadonlyArray<[string, string[], Record<string, string | undefined>]> = [
  ['two that changed names', ['alpha', 'bravo'], { alpha: 'bravo', bravo: 'alpha' }],
  ['one renamed, another under its name', ['alpha'], { bravo: 'alpha', alpha: undefined }],
  ['one renamed, another under its name, last', ['bravo'], { alpha: 'bravo', bravo: undefined }],
  ['one renamed to a removed one’s', ['alpha', 'bravo'], { alpha: 'bravo' }],
  ['one renamed to a removed one’s, last', ['alpha', 'bravo'], { bravo: 'alpha' }],
  [
    'three that changed names round',
    ['alpha', 'bravo', 'charlie'],
    { alpha: 'bravo', bravo: 'charlie', charlie: 'alpha' },
  ],
]
const NEW_KEY = '0b1c8e3a-1251-4a5b-9c1d-000000001259'
const keyLine = (key: string | undefined) => (key ? `key: '${key}', ` : '')

/** What is told apart in files: how it is written, and what the site has, by name. */
const WRITTEN: ReadonlyArray<
  [
    string,
    (all: Record<string, string | undefined>) => Record<string, string>,
    (db: Db) => Promise<ReadonlyArray<{ alias?: string | null | undefined; key: string }>>,
  ]
> = [
  [
    'types',
    (all) =>
      Object.fromEntries(
        Object.entries(all).map(([alias, key]) => [
          `components/content-types/${alias}.type.ts`,
          `import { pageType } ${FROM}\n\nexport const ${alias} = pageType({ ${keyLine(key)}name: 'A' })\n`,
        ]),
      ),
    (db) => new ContentTypeRepository(db).all(),
  ],
  [
    'fields',
    (all) => ({
      'components/content-types/article.type.ts': `import { pageType, textstring } ${FROM}

export const article = pageType({
  name: 'Article',
  properties: {
${Object.entries(all)
  .map(([alias, key]) => `    ${alias}: { ${keyLine(key)}type: textstring, name: 'A' },`)
  .join('\n')}
  },
})
`,
    }),
    async (db) => (await new ContentTypeRepository(db).byAlias('article'))?.properties ?? [],
  ],
  [
    'data types',
    (all) =>
      Object.fromEntries(
        Object.entries(all).map(([alias, key]) => [
          `components/data-types/${alias}.type.ts`,
          `import { dataType } ${FROM}

export const ${alias} = dataType({
  ${keyLine(key)}name: 'A',
  editor: 'Umbraco.TextBox',
  editorUi: 'Umb.PropertyEditorUi.TextBox',
})
`,
        ]),
      ),
    (db) => new DataTypeRepository(db).all(),
  ],
]

describe(`names put back in files that state no key (${dialectUnderTest})`, () => {
  for (const [what, write, read] of WRITTEN)
    test.each(UNDONE)(`${what}: %s`, async (_, names, after) => {
      const { db, sync } = await fromFiles(write)
      const all = async () =>
        Object.fromEntries(
          (await read(db)).flatMap(({ alias, key }) =>
            alias && ['alpha', 'bravo', 'charlie'].includes(alias) ? [[alias, key]] : [],
          ),
        )
      const applied = async (named: Record<string, string | undefined>) => {
        const report = await sync(named)
        expect(report.action, report.reason).toBe('applied')
        expect(report.assignedKeys).toEqual([])
      }
      const plain = Object.fromEntries(names.map((alias) => [alias, undefined]))
      await applied(plain)
      const before = await all()
      expect(Object.keys(before).sort()).toEqual(names)
      const stated = Object.fromEntries(
        Object.entries(after).map(([alias, was]) => [
          alias,
          was === undefined ? NEW_KEY : before[was],
        ]),
      )
      await applied(stated)
      expect(await all()).toEqual(stated as Record<string, string>)
      await applied(plain)
      expect(await all()).toEqual(before)
    })
})
