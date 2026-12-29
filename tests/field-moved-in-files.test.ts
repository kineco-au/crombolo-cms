/**
 * Story 928: a property cut from one definition file to another with its `key` is moved, whichever
 * type is saved first; a key two files claim is refused by name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  seedContent,
  seedIdentity,
} from '@crombolo/data'
import {
  loadSchemaDirectory,
  propertyKeyFor,
  runCheck,
  type SyncOptions,
  syncSchema,
  typeKeyFor,
} from '@crombolo/schema'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const KEY = '0b1c8e3a-1111-4a5b-9c1d-000000000928'
type Kind = 'document' | 'media' | 'member'
type Call = 'pageType' | 'blockType' | 'composition' | 'mediaType' | 'memberType' | 'formType'
const FOLDER: Record<Kind, string> = {
  document: 'components/content-types',
  media: 'components/media-types',
  member: 'schema/member-types',
}

interface Fields {
  /** The key `extra` is written with; `derived` for none, absent for no `extra`. */
  extra?: string
  type?: string
  composes?: string
}
const definition = (
  call: Call,
  alias: string,
  { extra, type = 'textstring', composes }: Fields,
) => `
import { ${[...new Set([call, 'textstring', type])].join(', ')} } from '@crombolo/crombolo/schema'
${composes ? `import { ${composes} } from './${composes}.type.ts'` : ''}

export const ${alias} = ${call}({
  name: '${alias}',
  ${composes ? `compositions: [${composes}],` : ''}
  properties: {
    words: { type: textstring, name: 'Words' },
    ${extra ? `extra: { ${extra === 'derived' ? '' : `key: '${extra}', `}type: ${type}, name: 'Extra' },` : ''}
  },
})
`

/** Two types of a kind: `first` is composed of `second` where the move is between those. */
interface Pair {
  kind: Kind
  calls: [Call, Call]
  composed?: boolean
}
const PAIRS: Record<string, Pair> = {
  'two page types': { kind: 'document', calls: ['pageType', 'pageType'] },
  'a page type and its composition': {
    kind: 'document',
    calls: ['pageType', 'composition'],
    composed: true,
  },
  'two block types': { kind: 'document', calls: ['blockType', 'blockType'] },
  'a form’s type and its composition': {
    kind: 'document',
    calls: ['formType', 'composition'],
    composed: true,
  },
  'two media types': { kind: 'media', calls: ['mediaType', 'mediaType'] },
  'two member types': { kind: 'member', calls: ['memberType', 'memberType'] },
}
const ALIASES = ['first', 'second'] as const
type Alias = (typeof ALIASES)[number]

function files(pair: Pair, fields: Record<Alias, Fields>): Record<string, string> {
  return Object.fromEntries(
    ALIASES.map((alias, i) => [
      `${FOLDER[pair.kind]}/${alias}.type.ts`,
      definition(pair.calls[i] as Call, alias, {
        ...fields[alias],
        // `second` is lent, so its own field is of another name.
        ...(pair.composed && alias === 'first' ? { composes: 'second' } : {}),
      }).replace(alias === 'second' ? 'words: {' : 'none', alias === 'second' ? 'lent: {' : 'none'),
    ]),
  )
}

async function site() {
  const db = await migratedDb()
  open.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  let release = 0
  let last = ''
  const nodeAt = (version: string) => ({ nodeId: 'node-a', version, revision: '1' })
  const loaded = (version: string, given: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-moved-'))
    dirs.push(root)
    writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...given })
    return loadSchemaDirectory(join(root, 'schema'))
  }
  return {
    db,
    /** Files of the next version, or of the last again. */
    sync: (
      given: Record<string, string>,
      options: Partial<SyncOptions> & { again?: boolean } = {},
    ) => {
      const { again, ...rest } = options
      if (!again) last = `1.0.${release++}`
      return syncSchema(db, loaded(last, given), nodeAt(last), { mode: 'development', ...rest })
    },
    check: (given: Record<string, string>) => {
      const version = `1.0.${release++}`
      return runCheck(db, loaded(version, given), nodeAt(version), { mode: 'development' })
    },
    fields: async (kind: Kind) => {
      const types = new ContentTypeRepository(db, { kind })
      return Object.fromEntries(
        await Promise.all(
          ALIASES.map(async (alias) => {
            const type = await types.byAlias(alias)
            const found = type?.properties.find((p) => p.alias === 'extra')
            return [alias, found?.key]
          }),
        ),
      )
    },
    page: async (alias: Alias) => {
      const docs = new DocumentRepository(db, { nodeState: nodeAt(last) })
      const type = await new ContentTypeRepository(db).byAlias(alias)
      const { key } = await docs.create({
        key: crypto.randomUUID(),
        contentTypeKey: type?.key as string,
        parentKey: null,
        componentKey: null,
        variants: [{ culture: null, segment: null, name: 'One' }],
        values: [{ alias: 'extra', culture: null, segment: null, value: 'Written' }],
        userId: 1,
      })
      return async () =>
        (await new DocumentRepository(db, { nodeState: nodeAt(last) }).byKey(key))?.values.find(
          (v) => v.alias === 'extra',
        )?.value
    },
  }
}

const on = (alias: Alias, extra = KEY, type?: string): Record<Alias, Fields> => ({
  first: {},
  second: {},
  [alias]: { extra, ...(type ? { type } : {}) },
})
const other = (alias: Alias): Alias => (alias === 'first' ? 'second' : 'first')

describe(`a property cut from one file to another (${dialectUnderTest})`, () => {
  for (const [what, pair] of Object.entries(PAIRS))
    for (const from of ALIASES)
      test(`${what}, from the ${from}`, async () => {
        const s = await site()
        const into = other(from)
        const at = await s.sync(files(pair, on(from)))
        expect(`${at.action} ${JSON.stringify(at.problems ?? [])}`).toBe('applied []')
        const pages = pair.calls[0] === 'pageType'
        const value = pages ? await s.page(pair.composed ? 'first' : from) : undefined
        expect((await s.sync(files(pair, on(into)))).action).toBe('applied')
        expect(await s.fields(pair.kind)).toEqual({ [from]: undefined, [into]: KEY })
        if (value) expect(await value()).toBe(pair.composed ? 'Written' : undefined)
        // And back, where it was.
        expect((await s.sync(files(pair, on(from)))).action).toBe('applied')
        expect(await s.fields(pair.kind)).toEqual({ [into]: undefined, [from]: KEY })
        if (value) expect(await value()).toBe('Written')
      })

  const PAGES = PAIRS['two page types'] as Pair
  const COMPOSED = PAIRS['a page type and its composition'] as Pair

  test('to a type that had one of its name, whose values are kept', async () => {
    const s = await site()
    await s.sync(files(PAGES, { first: { extra: KEY }, second: { extra: 'derived' } }))
    const value = await s.page('second')
    await s.sync(files(PAGES, on('first')))
    await s.sync(files(PAGES, on('second')))
    expect(await s.fields('document')).toEqual({ first: undefined, second: KEY })
    expect(await value()).toBeUndefined()
    const own = propertyKeyFor(typeKeyFor('document', 'second'), 'extra')
    await s.sync(files(PAGES, on('second', own)))
    expect(await value()).toBe('Written')
  })

  test('in place of one of its name, taken out by the same files', async () => {
    const s = await site()
    await s.sync(files(PAGES, { first: { extra: KEY }, second: { extra: 'derived' } }))
    expect((await s.sync(files(PAGES, on('second')))).action).toBe('applied')
    expect(await s.fields('document')).toEqual({ first: undefined, second: KEY })
  })

  test('two that change places', async () => {
    const s = await site()
    const theirs = '0b1c8e3a-1111-4a5b-9c1d-000000000929'
    await s.sync(files(PAGES, { first: { extra: KEY }, second: { extra: theirs } }))
    await s.sync(files(PAGES, { first: { extra: theirs }, second: { extra: KEY } }))
    expect(await s.fields('document')).toEqual({ first: theirs, second: KEY })
  })

  test('from a type whose file goes too', async () => {
    const s = await site()
    await s.sync(files(PAGES, on('first')))
    const { 'components/content-types/second.type.ts': second } = files(PAGES, on('second'))
    await s.sync({ 'components/content-types/second.type.ts': second as string })
    expect(await s.fields('document')).toEqual({ first: undefined, second: KEY })
  })

  test('from a page type to a media type, and back', async () => {
    const s = await site()
    const file = (alias: Alias) => {
      const has = on(alias)
      return {
        'components/content-types/first.type.ts': definition('pageType', 'first', has.first),
        'components/media-types/second.type.ts': definition('mediaType', 'second', has.second),
      }
    }
    for (const alias of ['first', 'second', 'first'] as const) {
      expect((await s.sync(file(alias))).action).toBe('applied')
      expect((await s.fields('document')).first).toBe(alias === 'first' ? KEY : undefined)
      expect((await s.fields('media')).second).toBe(alias === 'second' ? KEY : undefined)
    }
  })

  test('an upgrade made ready leaves it where it was until the site moves over', async () => {
    const s = await site()
    await s.sync(files(COMPOSED, on('first')))
    const value = await s.page('first')
    const next = files(COMPOSED, on('second'))
    const ready = await s.sync(next, { status: 'prepared' })
    expect(ready.action).toBe('applied')
    expect(ready.deferred).toContain('second.extra (moved from first)')
    expect(await s.fields('document')).toEqual({ first: KEY, second: undefined })
    expect(await value()).toBe('Written')
    expect((await s.sync(next, { again: true })).action).toBe('applied')
    expect(await s.fields('document')).toEqual({ first: undefined, second: KEY })
    expect(await value()).toBe('Written')
  })

  test('one that becomes another data type as it moves has its values checked', async () => {
    const s = await site()
    await s.sync(files(COMPOSED, on('first')))
    await s.page('first')
    const { findings } = await s.check(files(COMPOSED, on('second', KEY, 'mediaPicker')))
    expect(findings.map((f) => [f.kind, f.code])).toContainEqual(['person', 'value-conversion'])
  })
})

describe(`a key two types claim (${dialectUnderTest})`, () => {
  for (const [what, pair] of Object.entries(PAIRS)) {
    if (pair.composed) continue
    test(`${what}: refused by name, and nothing is changed`, async () => {
      const s = await site()
      await s.sync(files(pair, on('first')))
      const both = await s.sync(files(pair, { first: { extra: KEY }, second: { extra: KEY } }))
      expect(both.action).toBe('refused')
      expect(both.problems?.map((p) => p.message)).toEqual(['key already used by "first.extra"'])
      expect(await s.fields(pair.kind)).toEqual({ first: KEY, second: undefined })
    })
  }

  test('one with the key moved, and one made again where it was, with none', async () => {
    const s = await site()
    const pair = PAIRS['two page types'] as Pair
    const derived = propertyKeyFor(typeKeyFor('document', 'first'), 'extra')
    await s.sync(files(pair, on('first', 'derived')))
    await s.sync(files(pair, on('second', derived)))
    expect(await s.fields('document')).toEqual({ first: undefined, second: derived })
    const both = await s.sync(
      files(pair, { first: { extra: 'derived' }, second: { extra: derived } }),
    )
    expect(both.action).toBe('refused')
    expect(both.problems?.map((p) => p.message)).toEqual(['key already used by "first.extra"'])
    expect(await s.fields('document')).toEqual({ first: undefined, second: derived })
  })
})
