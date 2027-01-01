/** Story 1284: what is saved to a site's files while an import runs, or before it is finished, is kept. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { ChangeRepository, LanguageRepository, stayedIn } from '@crombolo/data'
import { importsToFinish } from '../packages/server/src/import-finish.ts'
import { type SinceCopied, sinceCopied } from '../packages/server/src/since-copied.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { brought, bundleOfNow } from './support/import-cut-short.ts'
import { schemaTs } from './support/schema-files.ts'
import { meanwhile } from './support/stopped-at.ts'

setDefaultTimeout(60_000)
const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const shown = (by: string) => `export default () => <p>${by}</p>\n`
const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const brought = pageType({ name: 'Brought', allowAtRoot: true, properties: { title: { type: textstring, name: 'Title' } } })
`
const OURS = {
  'components/parts/same.tsx': shown('Ours'),
  'components/parts/changed.tsx': shown('Ours'),
  'components/parts/deleted.tsx': shown('Ours'),
  'components/parts/here.tsx': shown('Ours'),
}
const THEIRS = {
  'schema/schema.ts': schemaTs('9.0.0'),
  'components/content-types/brought.type.ts': TYPE,
  'components/parts/same.tsx': shown('Theirs'),
  'components/parts/changed.tsx': shown('Theirs'),
  'components/parts/deleted.tsx': shown('Theirs'),
}

async function ready(whole = false) {
  const { h, root, close } = await contentSite({ schemaWritable: true }, OURS)
  closing.push(close)
  const { db, config } = h.server
  const { bundle, gone } = await bundleOfNow(db, THEIRS, { whole })
  closing.push(gone)
  const text = (path: string) => {
    const at = join(root, path)
    return existsSync(at) ? readFileSync(at, 'utf8') : null
  }
  return {
    db,
    config,
    h,
    text,
    by: (part: string) => text(`components/parts/${part}.tsx`)?.match(/<p>(.*)<\/p>/)?.[1] ?? null,
    writes: (part: string, by = 'Mine') =>
      writeFileSync(join(root, `components/parts/${part}.tsx`), shown(by)),
    deletes: (part: string) => rmSync(join(root, `components/parts/${part}.tsx`)),
    addsSwedish: async () => {
      const put = await h.post(`${V1}/language`, {
        ...{ isoCode: 'sv-SE', name: 'Swedish', isDefault: false, isMandatory: false },
        fallbackIsoCode: null,
      })
      expect(put.status).toBe(201)
    },
    swedish: async () => ({
      row: (await new LanguageRepository(db).byIso('sv-SE')) !== undefined,
      file: text('schema/languages.ts')?.includes('sv-SE') ?? false,
    }),
    type: (alias: string) =>
      writeFileSync(
        join(root, `components/content-types/${alias}.type.ts`),
        TYPE.replace('brought', alias).replace('Brought', alias),
      ),
    files: () => readdirSync(join(root, 'components'), { recursive: true }).map(String).sort(),
    stayed: async (run: string) =>
      (await new ChangeRepository(db).itemsOf(run, { pages: true }))
        .flatMap((item) => stayedIn(item) ?? [])
        .map((path) => String(path).replace(/^components\/parts\/(.*)\.tsx$/, '$1'))
        .sort(),
    imports: (how: { replace?: 'replace' } = {}) => brought(db, config, bundle, how),
  }
}

describe('what becomes of a file the site had as an import copied it (story 1284)', () => {
  const CASES: Array<[string, SinceCopied, ...Array<ReturnType<typeof sinceCopied>>]> = [
    ['not changed', { copied: 'a', now: 'a', next: 'b' }, 'import', 'import'],
    [
      'not changed, and not in the bundle',
      { copied: 'a', now: 'a', next: null },
      'import',
      'import',
    ],
    [
      'not there, and the bundle has it',
      { copied: null, now: null, next: 'b' },
      'import',
      'import',
    ],
    ['changed, and the bundle has another', { copied: 'a', now: 'c', next: 'b' }, 'named', 'named'],
    ['changed, and the bundle has none', { copied: 'a', now: 'c', next: 'a' }, 'site', 'named'],
    [
      'changed, and a replace takes it out',
      { copied: 'a', now: 'c', next: null },
      'named',
      'named',
    ],
    ['changed to what the bundle has', { copied: 'a', now: 'b', next: 'b' }, 'site', 'site'],
    ['added', { copied: null, now: 'c', next: null }, 'site', 'named'],
    ['added, and the bundle has another', { copied: null, now: 'c', next: 'b' }, 'named', 'named'],
    [
      'deleted, and the bundle has another',
      { copied: 'a', now: null, next: 'b' },
      'named',
      'named',
    ],
    ['deleted, and the bundle has none', { copied: 'a', now: null, next: 'a' }, 'site', 'named'],
  ]
  for (const [which, file, merge, replace] of CASES)
    test(which, () => {
      expect([sinceCopied(file, false), sinceCopied(file, true)]).toEqual([merge, replace])
    })
})

describe(`saved while an import runs (${dialectUnderTest}, story 1284)`, () => {
  for (const replace of [false, true]) {
    const of = replace ? 'a whole replace' : 'an import'
    test(`a language and files changed during ${of} stay`, async () => {
      const s = await ready(replace)
      const run = await meanwhile(
        'import:staged',
        async () => {
          await s.addsSwedish()
          s.writes('added')
          s.writes('changed')
          s.deletes('deleted')
        },
        () => s.imports(replace ? { replace: 'replace' } : {}),
      )
      expect(await s.swedish()).toEqual({ row: true, file: true })
      expect(['added', 'changed', 'deleted', 'same', 'here'].map(s.by)).toEqual([
        ...['Mine', 'Mine', null, 'Theirs'],
        replace ? null : 'Ours',
      ])
      expect(s.text('components/content-types/brought.type.ts')).toBe(TYPE)
      expect(await s.stayed(run)).toEqual(
        replace ? ['added', 'changed', 'deleted', 'schema/languages.ts'] : ['changed', 'deleted'],
      )
    })
  }

  test('files that never stop changing refuse it, with nothing of it left', async () => {
    const s = await ready()
    let times = 0
    const over = atStopPoints((at) => {
      if (at === 'import:settled') s.type(`changing${++times}`)
    })
    const before = s.files()
    await expect(s.imports()).rejects.toThrow('nothing was imported')
    over()
    expect(times).toBe(5)
    expect(s.files().filter((path) => !path.includes('changing'))).toEqual(before)
    expect(await importsToFinish(s.db)).toEqual([])
    expect(readdirSync(join(s.config.siteDir, '.crombolo/transfer'))).toEqual([])
  })
})
