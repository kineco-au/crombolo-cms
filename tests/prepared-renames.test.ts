/**
 * Story 1127: under a prepared sync a renamed field stays as servers on the old files read it, also
 * where the new files use its name for another; the cut-over does the rest.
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
import { loadSchemaDirectory, type SyncOptions, syncSchema } from '@crombolo/schema'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const TYPE = '0b1c8e3a-1111-4a5b-9c1d-000000001127'
const key = (n: number) => `0b1c8e3a-1111-4a5b-9c1d-00000000112${n}`
/** Its fields by name: a key's number, a key, or none for one of its own. */
type Fields = Record<string, number | string | undefined>
const at = (version: string) => ({ nodeId: 'node-a', version, revision: '1' })

/** A site's files, whose page type has these fields. */
function files(version: string, properties: Fields) {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-prepared-'))
  dirs.push(root)
  const lines = Object.entries(properties).map(
    ([alias, n]) =>
      `    ${alias}: { ${n === undefined ? '' : `key: '${typeof n === 'number' ? key(n) : n}', `}type: textstring, name: '${alias}' },`,
  )
  writeFiles(root, {
    'schema/schema.ts': schemaTs(version),
    'components/content-types/article.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  key: '${TYPE}',
  name: 'Page',
  allowAtRoot: true,
  properties: {
${lines.join('\n')}
  },
})
`,
  })
  return loadSchemaDirectory(join(root, 'schema'))
}

/** A site with a page whose every field holds its own first name. */
async function site(before: Fields) {
  const db = await migratedDb()
  open.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  const sync = (version: string, properties: Fields, options: Partial<SyncOptions> = {}) =>
    syncSchema(db, files(version, properties), at(version), { mode: 'production', ...options })
  expect((await sync('1.0.0', before)).action).toBe('applied')
  const docs = () => new DocumentRepository(db, { nodeState: { version: '1.0.0', revision: '1' } })
  const typeKey = (await new ContentTypeRepository(db).byAlias('article'))?.key as string
  const page = await docs().create({
    key: crypto.randomUUID(),
    contentTypeKey: typeKey,
    parentKey: null,
    componentKey: null,
    variants: [{ culture: null, segment: null, name: 'One' }],
    values: Object.keys(before).map((alias) => ({
      alias,
      culture: null,
      segment: null,
      value: alias,
    })),
    userId: 1,
  })
  /** The page's values by the names its type has now. */
  const values = async () => {
    const type = await new ContentTypeRepository(db).byAlias('article')
    const held = (await docs().byKey(page.key))?.values ?? []
    return Object.fromEntries(
      (type?.properties ?? []).map(({ alias }) => [
        alias,
        held.find((v) => v.alias === alias)?.value ?? null,
      ]),
    )
  }
  return { db, sync, values }
}

describe(`a prepared sync, then the cut-over (${dialectUnderTest})`, () => {
  for (const [what, before, next, waits, after, over] of [
    [
      'a renamed field whose name a new one has',
      { summary: 1 },
      { intro: 1, summary: undefined },
      ['article.summary (rename to intro)', 'article.summary (new)'],
      { intro: 'summary', summary: null },
      { renamed: ['article.summary to intro'], retired: [] },
    ],
    [
      'a chain of three',
      { a: 1, b: 2, c: 3 },
      { b: 1, c: 2, d: 3 },
      ['article.a (rename to b)', 'article.b (rename to c)', 'article.c (rename to d)'],
      { b: 'a', c: 'b', d: 'c' },
      { renamed: ['article.a to b', 'article.b to c', 'article.c to d'], retired: [] },
    ],
    [
      'two that swap names',
      { a: 1, b: 2 },
      { b: 1, a: 2 },
      ['article.a (rename to b)', 'article.b (rename to a)'],
      { a: 'b', b: 'a' },
      { renamed: ['article.a to b', 'article.b to a'], retired: [] },
    ],
    [
      'a removed field whose name another takes',
      { summary: 1, intro: 2 },
      { intro: 1 },
      ['article.summary (rename to intro)', 'article.intro (retire)'],
      { intro: 'summary' },
      { renamed: ['article.summary to intro'], retired: ['article.intro'] },
    ],
  ] as const)
    test(what, async () => {
      const { sync, values } = await site(before)
      const asBefore = Object.fromEntries(Object.keys(before).map((alias) => [alias, alias]))
      for (const time of ['once', 'twice']) {
        const ready = await sync('1.0.1', next, { status: 'prepared' })
        if (time === 'once') {
          expect(ready.deferred).toEqual([...waits])
          expect([ready.created.properties, ready.renamed, ready.retired]).toEqual([0, [], []])
        }
        expect([time, await values()]).toEqual([time, asBefore])
      }
      const done = await sync('1.0.1', next)
      expect(done.action).toBe('applied')
      expect({ renamed: done.renamed, retired: done.retired }).toEqual({
        renamed: [...over.renamed],
        retired: [...over.retired],
      })
      expect(await values()).toEqual(after)
    })

  test('a second set of files prepared before the cut-over reads as the first', async () => {
    const { sync, values } = await site({ summary: 1 })
    await sync('1.0.1', { intro: 1, summary: undefined }, { status: 'prepared' })
    const next = { lead: 1, summary: undefined, more: undefined }
    const again = await sync('1.0.2', next, { status: 'prepared' })
    expect(again.deferred).toEqual(['article.summary (rename to lead)', 'article.summary (new)'])
    expect(again.created.properties).toBe(1)
    expect(await values()).toEqual({ summary: 'summary', more: null })
    await sync('1.0.2', next)
    expect(await values()).toEqual({ lead: 'summary', summary: null, more: null })
  })

  test('a new field whose name gives the key the renamed one has is refused, naming it', async () => {
    const { sync, values, db } = await site({ summary: undefined })
    const type = await new ContentTypeRepository(db).byAlias('article')
    const next = { intro: type?.properties[0]?.key, summary: undefined }
    for (const status of ['prepared', 'current'] as const) {
      const { action, problems } = await sync('1.0.1', next, { status })
      expect([action, problems.map(({ message }) => message)]).toEqual([
        'refused',
        ['key already used by "article.intro"'],
      ])
    }
    expect(await values()).toEqual({ summary: 'summary' })
  })
})
