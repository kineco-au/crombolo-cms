/** A publish's files under other names until it has committed, and what a start does with those left (story 1098). */

import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { type Db, fileHash, SiteFileRepository } from '@crombolo/data'
import { noteWork } from '../packages/server/src/journal.ts'
import {
  type FileChange,
  filesHands,
  finishEarlierFiles,
  MAIN_FILES,
  putFiles,
} from '../packages/server/src/main-files.ts'
import {
  endPrepared,
  foldersNoted,
  foldersPrepared,
  NotPrepared,
  prepareFiles,
} from '../packages/server/src/prepared-files.ts'
import {
  hashStart,
  isPreparedPath,
  type NextForPrepared,
  nextForPrepared,
  preparedId,
  preparedName,
  readPreparedName,
} from '../packages/server/src/prepared-names.ts'
import { ensureDatabaseId } from '../packages/server/src/publish-journal.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { writeFiles } from './support/schema-files.ts'

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const OURS = '0a1b2c3d-0000-4000-8000-000000000000'
const ID = preparedId(OURS, 'ffeeddcc-1111')

test('a prepared file’s name says what it is, and no other file’s does', () => {
  const said = { name: 'heading.tsx', id: ID, made: 2, before: 'none', as: 'new' } as const
  expect(preparedName(said)).toBe('.heading.tsx.0a1b2c3dffeeddcc-2-none.new')
  expect(readPreparedName(preparedName(said))).toEqual(said)
  expect(isPreparedPath(`parts/${preparedName({ ...said, as: 'gone' })}`)).toBe(true)
  for (const other of ['heading.tsx', '.heading.tsx.new', '.gitignore', 'a.new'])
    expect(isPreparedPath(other)).toBe(false)
})

describe('what a start does with a prepared file', () => {
  const [was, is] = [fileHash('was'), fileHash('is')]
  const file = { id: ID, before: hashStart(was), as: 'new' as const, hash: is }
  const here = { database: OURS, noted: false, now: was, listed: is, lists: true }
  const cases: Array<[string, Partial<typeof file> | { as: 'gone' }, object, NextForPrepared]> = [
    ['its publish was finished elsewhere', {}, {}, 'put'],
    ['a note names it', {}, { noted: true }, 'leave'],
    ['another database’s', {}, { database: crypto.randomUUID().replace(/^./, 'e') }, 'leave'],
    ['its publish was never made', {}, { listed: was }, 'remove'],
    ['the site has gone on since', {}, { listed: fileHash('later') }, 'remove'],
    ['the file was changed since', {}, { now: fileHash('mine') }, 'remove'],
    ['the file is in place', {}, { now: is }, 'remove'],
    ['the site keeps no list of it', {}, { lists: false }, 'remove'],
    [
      'one that is to go, and is never listed',
      { as: 'gone' },
      { listed: undefined, lists: false },
      'remove',
    ],
    ['a new file', { before: 'none' }, { now: undefined }, 'put'],
    ['one that is to go', { as: 'gone' }, { listed: undefined }, 'put'],
    ['one that is to go and was kept', { as: 'gone' }, { listed: was }, 'remove'],
  ]
  test.each(cases)('%s', (_what, given, standing, next) => {
    expect(nextForPrepared({ ...file, ...given }, { ...here, ...standing })).toBe(next)
  })
})

function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'prepared-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, files)
  const dirs = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    stylesheetsDir: join(root, 'css'),
    scriptsDir: join(root, 'scripts'),
  }
  mkdirSync(dirs.schemaDir, { recursive: true })
  const all = () =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.parentPath.endsWith('.crombolo'))
      .map((entry) => entry.name)
      .toSorted()
  const text = (path: string) =>
    existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null
  return { root, dirs, all, text }
}

const CHANGES: FileChange[] = [
  { key: 'stylesheets/a.css', before: 'was', after: 'is' },
  { key: 'stylesheets/new/deep/b.css', before: null, after: 'is' },
  { key: 'stylesheets/c.css', before: 'was', after: null },
  { key: 'site/domains.ts', before: 'was', after: 'is' },
]
const SITE = { 'css/a.css': 'was', 'css/c.css': 'was', 'domains.ts': 'was' }

test('files are prepared beside their places, then put there or taken away again', async () => {
  const s = site(SITE)
  const [taken, kept] = [
    prepareFiles(s.dirs, CHANGES, ID),
    prepareFiles(s.dirs, CHANGES, preparedId(OURS, 'aa')),
  ]
  expect(s.text('css/a.css')).toBe('was')
  taken.remove()
  expect(existsSync(join(s.root, 'css/new/deep'))).toBe(true)
  await putFiles(s.dirs, { files: kept.files })
  expect(s.all()).toEqual(['a.css', 'b.css', 'domains.ts'])
  expect([s.text('css/a.css'), s.text('css/new/deep/b.css'), s.text('domains.ts')]).toEqual([
    'is',
    'is',
    'is',
  ])
})

test('one that can’t be written takes the others away with it', () => {
  const s = site({ ...SITE, 'css/new': 'in the way' })
  expect(() => prepareFiles(s.dirs, CHANGES, ID)).toThrow(NotPrepared)
  expect(s.all()).toEqual(['a.css', 'c.css', 'domains.ts', 'new'])
  const t = site(SITE)
  prepareFiles(t.dirs, CHANGES, ID).remove()
  expect(existsSync(join(t.root, 'css/new'))).toBe(false)
})

test('a file changed by hand is left, and its prepared one goes', async () => {
  const s = site(SITE)
  const { files } = prepareFiles(s.dirs, CHANGES, ID)
  writeFiles(s.root, { 'css/a.css': 'mine' })
  await putFiles(s.dirs, { files })
  expect(s.text('css/a.css')).toBe('mine')
  expect(s.all()).toEqual(['a.css', 'b.css', 'domains.ts'])
})

describe(`a start ends what no note names (${dialectUnderTest})`, () => {
  const database = async (): Promise<{ db: Db; id: string }> => {
    const db = await migratedDb()
    cleanup.push(() => db.close())
    return { db, id: preparedId(await ensureDatabaseId(db), crypto.randomUUID()) }
  }

  test('removed where its publish was never made, with the folders made for it', async () => {
    const { db, id } = await database()
    const s = site(SITE)
    await new SiteFileRepository(db).take(
      new Map([
        ['stylesheets/a.css', 'was'],
        ['stylesheets/c.css', 'was'],
      ]),
    )
    prepareFiles(s.dirs, CHANGES, id)
    await endPrepared(db, s.dirs)
    expect(s.all()).toEqual(['a.css', 'c.css', 'domains.ts'])
    expect(existsSync(join(s.root, 'css/new'))).toBe(false)
    expect(s.text('css/a.css')).toBe('was')
  })

  test('removed from any folder the site’s code is in, and never from one that holds none', async () => {
    const { db, id } = await database()
    const s = site({ ...SITE, 'src/words/a.ts': 'was' })
    const change = { before: 'was', after: 'is' }
    prepareFiles(s.dirs, [{ key: 'site/src/words/a.ts', ...change }], id)
    // Looked for only where a publish said it would write: a site's folder can hold a great many files.
    const elsewhere = preparedName({ name: 'b.ts', id, made: 0, before: 'none', as: 'new' })
    writeFiles(s.root, { 'node_modules/one/.x.new': 'kept', [`large/${elsewhere}`]: 'kept' })
    expect(foldersPrepared(s.root)).toEqual(['src/words'])
    expect(s.all().filter(isPreparedPath)).toHaveLength(2)
    await endPrepared(db, s.dirs)
    expect(s.all()).toEqual([elsewhere, '.x.new', 'a.css', 'a.ts', 'c.css', 'domains.ts'])
    expect(s.text('src/words/a.ts')).toBe('was')
  })

  const IN = { before: 'was', after: 'is' }
  const noteOf = (root: string) => join(root, '.crombolo', 'prepared-in.json')

  test('put in place in a folder of its own where its publish was made, and the note of it goes', async () => {
    const { db, id } = await database()
    const s = site({ ...SITE, 'src/words/a.ts': 'was' })
    const { files } = prepareFiles(s.dirs, [{ key: 'site/src/words/a.ts', ...IN }], id)
    await db.transaction((tx) => noteWork(tx, MAIN_FILES, { files }))
    const hands = filesHands({ dirs: () => s.dirs, bytes: () => Promise.reject(new Error('none')) })
    await finishEarlierFiles(db, hands)
    await endPrepared(db, s.dirs)
    expect(s.text('src/words/a.ts')).toBe('is')
    expect(s.all().filter(isPreparedPath)).toEqual([])
    expect(existsSync(noteOf(s.root))).toBe(false)
  })

  test('two publishes keep each other’s folders, until neither has a file left', async () => {
    const { db, id } = await database()
    const s = site({ 'src/a.ts': 'was', 'lib/b.ts': 'was' })
    prepareFiles(s.dirs, [{ key: 'site/src/a.ts', ...IN }], id)
    const second = prepareFiles(s.dirs, [{ key: 'site/lib/b.ts', ...IN }], id)
    expect(foldersPrepared(s.root)).toEqual(['lib', 'src'])
    await db.transaction((tx) => noteWork(tx, MAIN_FILES, { files: second.files }))
    await endPrepared(db, s.dirs)
    expect(s.all().filter(isPreparedPath)).toEqual([second.files[0]?.prepared as string])
    expect(foldersPrepared(s.root)).toEqual(['lib', 'src'])
    second.remove()
    await endPrepared(db, s.dirs)
    expect(existsSync(noteOf(s.root))).toBe(false)
  })

  test('nothing was prepared yet: only the note goes', async () => {
    const { db } = await database()
    const s = site(SITE)
    writeFiles(s.root, { '.crombolo/prepared-in.json': '["src/words"]' })
    await endPrepared(db, s.dirs)
    expect(existsSync(noteOf(s.root))).toBe(false)
    expect(s.all()).toEqual(['a.css', 'c.css', 'domains.ts'])
  })

  test('a note changed by hand leads nowhere else, nor into the folders in one it names', async () => {
    const { db, id } = await database()
    const [s, other] = [site({ ...SITE, 'src/a.ts': 'was' }), site(SITE)]
    const left = preparedName({ name: 'b.ts', id, made: 0, before: 'none', as: 'new' })
    writeFiles(other.root, { [left]: 'kept' })
    writeFiles(s.root, {
      [`src/node_modules/one/${left}`]: 'kept',
      [`src/deeper/${left}`]: 'kept',
      '.crombolo/prepared-in.json': JSON.stringify([
        'src',
        other.root,
        relative(s.root, other.root),
        'src/node_modules/one',
        'linked',
      ]),
    })
    symlinkSync(other.root, join(s.root, 'linked'))
    await endPrepared(db, s.dirs)
    expect(other.text(left)).toBe('kept')
    expect(s.text(`src/node_modules/one/${left}`)).toBe('kept')
    expect(s.text(`src/deeper/${left}`)).toBe('kept')
  })

  test.each<[string, unknown, string[]]>([
    ['folders of the site, once each', ['src/words', 'lib', 'lib'], ['lib', 'src/words']],
    ['above the site', ['..', '../other', 'src/../../other'], []],
    ['from the root', ['/etc', '/'], []],
    ['the site itself', ['.', ''], []],
    ['packages', ['node_modules/one', 'src/node_modules'], []],
    ['those always looked in', ['routes/a', 'jobs'], []],
    ['what is no list of paths', { src: 1 }, []],
    ['what is no path', [1, null, 'src'], ['src']],
  ])('what a note may name: %s', (_what, said, folders) => {
    expect(foldersNoted(said)).toEqual(folders)
  })

  test('put in place where the site lists it, and left where a note names it', async () => {
    const { db, id } = await database()
    const s = site(SITE)
    const { files } = prepareFiles(s.dirs, CHANGES.slice(0, 3), id)
    const noted = prepareFiles(s.dirs, CHANGES.slice(3), id)
    await db.transaction((tx) => noteWork(tx, MAIN_FILES, { files: noted.files }))
    await new SiteFileRepository(db).take(
      new Map(files.flatMap(({ key, after }) => (after === null ? [] : [[key, after]]))),
    )
    await endPrepared(db, s.dirs)
    expect([s.text('css/a.css'), s.text('css/new/deep/b.css'), s.text('css/c.css')]).toEqual([
      'is',
      'is',
      null,
    ])
    expect(s.text('domains.ts')).toBe('was')
    expect(s.all().filter(isPreparedPath)).toEqual([noted.files[0]?.prepared as string])
  })
})
