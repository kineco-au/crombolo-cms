/** Work that writes the database and files is noted until it is done, and finished by the next server (story 1097). */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { connect, type Db, Locks, UnfinishedWorkRepository } from '@crombolo/data'
import {
  atWork,
  createJournal,
  ensurePlace,
  finishWork,
  leftWork,
  madeWork,
  noteWork,
  noteWorkFirst,
  placeOf,
  unfinishedSaid,
  type WorkHands,
  type WorkKind,
} from '../packages/server/src/journal.ts'
import { nextForFile, nextForWork } from '../packages/server/src/journal-decisions.ts'
import {
  afterFilesHands,
  type FilesDirs,
  filesHands,
  filesWaiting,
  MAIN_FILES,
  type MainFiles,
  restartReasonsOf,
} from '../packages/server/src/main-files.ts'
import { workMark } from '../packages/server/src/work-mark.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const database = async () => {
  const db = await migratedDb()
  cleanup.push(() => db.close())
  return db
}
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'journal-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

interface Said {
  what: string
}
const kind = (more: Partial<WorkKind<Said>> = {}): WorkKind<Said> => ({
  kind: 'a-test',
  lock: Locks.Schema,
  steps: () => ['one', 'two'],
  words: ({ what }) => `${what} isn’t finished.`,
  ...more,
})
const hands = (did: string[]): WorkHands<Said> => ({
  steps: {
    one: async ({ what }) => void did.push(`one ${what}`),
    two: async ({ what }) => void did.push(`two ${what}`),
  },
  takeBack: async ({ what }) => void did.push(`back ${what}`),
})
const held = (db: Db) => new UnfinishedWorkRepository(db).all()
const noted = (db: Db, what = 'a change') => db.transaction((tx) => noteWork(tx, kind(), { what }))
/** The mark of a server on another machine, made `ago` milliseconds since. */
const elsewhere = (ago: number) => ({
  ...workMark(),
  host: `not-${hostname()}`,
  at: Date.now() - ago,
})

describe('what is done about work that was noted', () => {
  const here = { place: 'here', atIt: undefined }
  test.each([
    ['the database has it', { made: true }, here, 'finish'],
    ['the database never had it', { made: false }, here, 'take-back'],
    ['somebody is at it', { made: false }, { ...here, atIt: true }, 'busy'],
    ['somebody finishes it', { made: true }, { ...here, atIt: true }, 'busy'],
    ['whoever was at it is gone', { made: false }, { ...here, atIt: false }, 'take-back'],
    ['they went after it was made', { made: true }, { ...here, atIt: false }, 'finish'],
    ['its files are in this folder', { made: true, place: 'here' }, here, 'finish'],
    ['its files are in another', { made: true, place: 'there' }, here, 'elsewhere'],
    [
      'this server has no folder',
      { made: true, place: 'there' },
      { ...here, place: undefined },
      'elsewhere',
    ],
  ] as const)('%s', (_name, work, from, next) => {
    expect(nextForWork(work, from)).toBe(next)
  })

  test.each([
    ['as it was', 'old', 'old', 'new', 'put'],
    ['as it is to be', 'new', 'old', 'new', 'there'],
    ['changed since by hand', 'mine', 'old', 'new', 'leave'],
    ['cut off as it was written', 'ne', 'old', 'new', 'put'],
    ['empty, as one just begun is', '', 'old', 'new', 'put'],
    ['new', null, null, 'new', 'put'],
    ['new, with one there already', 'mine', null, 'new', 'leave'],
    ['to go', 'old', 'old', null, 'put'],
    ['gone', null, 'old', null, 'there'],
    ['to go, and changed since', 'mine', 'old', null, 'leave'],
    ['removed by hand', null, 'old', 'new', 'leave'],
  ] as const)('a file %s', (_name, now, from, to, next) => {
    expect(nextForFile(now, from, to)).toBe(next)
  })
})

test.each([
  ['nothing it reads only as it starts', {}, []],
  ['the settings of what its code imports', { restart: ['forms'] }, ['Settings of forms changed']],
  [
    'its own code',
    { code: ['crombolo.config.ts', 'routes/a.ts'] },
    ['crombolo.config.ts and routes/a.ts published'],
  ],
  [
    'both',
    { restart: ['forms', 'crm'], code: ['routes/a.ts'] },
    ['Settings of forms, crm changed', 'routes/a.ts published'],
  ],
] as const)('the site waits for a restart after a publish of %s', (_name, work, reasons) => {
  const whole = { files: [], placed: true, ...work } as unknown as MainFiles
  expect(restartReasonsOf(whole)).toEqual([...reasons])
  expect(MAIN_FILES.steps(whole)).toEqual(reasons.length > 0 ? ['restart'] : [])
})

describe(`a note (${dialectUnderTest})`, () => {
  test('is made in a transaction, which the lock’s own is not', async () => {
    const db = await database()
    expect(() => noteWork(db, kind(), { what: 'it' })).toThrow('in the transaction of its work')
    await db.locks.withLock(Locks.Schema, async () => {
      expect(() => noteWork(db, kind(), { what: 'it' })).toThrow('in the transaction of its work')
    })
    expect(() => madeWork(db, 1)).toThrow('in the transaction')
    await db.transaction(async (tx) => {
      expect(() => noteWorkFirst(tx, kind(), { what: 'it' })).toThrow('before its transaction')
    })
    expect(await held(db)).toEqual([])
  })

  test('is there exactly when the work is, and gone once its last step is done', async () => {
    const db = await database()
    const undone = db.transaction(async (tx) => {
      await noteWork(tx, kind(), { what: 'it' })
      throw new Error('undone')
    })
    await expect(undone).rejects.toThrow('undone')
    expect(await held(db)).toEqual([])
    const id = await noted(db)
    const did: string[] = []
    expect(await finishWork(db, kind(), hands(did), id)).toBe('done')
    expect(did).toEqual(['one a change', 'two a change'])
    expect(await held(db)).toEqual([])
    expect(await finishWork(db, kind(), hands(did), id)).toBe('gone')
  })

  test('keeps the step that failed and those after it, and says why', async () => {
    const db = await database()
    const id = await noted(db)
    const did: string[] = []
    const two = async () => {
      throw new Error('The disk is full.')
    }
    const failing = { ...hands(did), steps: { ...hands(did).steps, two } }
    expect(await finishWork(db, kind(), failing, id)).toBe('failed')
    expect(await held(db)).toMatchObject([{ stepsDone: ['one'], problem: 'The disk is full.' }])
    expect(await unfinishedSaid(db, [kind() as WorkKind])).toEqual([
      'a change isn’t finished. The site will finish it within a minute, or when it next starts. The last try failed: The disk is full.',
    ])
    expect(await finishWork(db, kind(), hands(did), id)).toBe('done')
    expect(did).toEqual(['one a change', 'two a change'])
  })

  test('waits for the server that has a step this one hasn’t', async () => {
    const db = await database()
    await noted(db)
    const did: string[] = []
    const journal = createJournal(db)
    expect(await journal.finishAll()).toBe(0)
    journal.register(kind(), { steps: { two: hands(did).steps.two } })
    expect(await journal.finishAll()).toBe(0)
    journal.register(kind(), { steps: { one: hands(did).steps.one } })
    expect(await journal.finishAll()).toBe(1)
    expect(did).toEqual(['two a change', 'one a change'])
  })

  test('is finished once by two servers that start together, the first noted first', async () => {
    const db = await database()
    // SQLite has one server; on Postgres the lock is between the two.
    const other = dialectUnderTest === 'sqlite' ? db : await connect({ dialect: 'postgres' })
    if (other !== db) cleanup.push(() => other.close())
    for (const what of ['first', 'second']) await noted(db, what)
    const did: string[] = []
    const both = [db, other].map((on) => {
      const journal = createJournal(on)
      journal.register(kind(), hands(did))
      return journal.finishAll()
    })
    expect((await Promise.all(both)).reduce((all, one) => all + one)).toBe(2)
    expect(did).toEqual(['one first', 'two first', 'one second', 'two second'])
  })
})

describe(`work noted before its files (${dialectUnderTest})`, () => {
  const first = async (db: Db) => {
    const did: string[] = []
    const id = await noteWorkFirst(db, kind(), { what: 'a sync' })
    return { id, did, finish: () => finishWork(db, kind(), hands(did), id) }
  }

  test('is taken back unless the database had its part', async () => {
    const db = await database()
    const lost = await first(db)
    // This process is still at it, until it says it isn't.
    expect(await lost.finish()).toBe('waiting')
    await leftWork(db, lost.id)
    expect(await lost.finish()).toBe('taken-back')
    expect(lost.did).toEqual(['back a sync'])

    const made = await first(db)
    await db.transaction((tx) => madeWork(tx, made.id))
    await leftWork(db, made.id)
    expect(await made.finish()).toBe('done')
    expect(made.did).toEqual(['one a sync', 'two a sync'])
    expect(await held(db)).toEqual([])
  })

  test('is another machine’s for two minutes after it was last at it', async () => {
    const db = await database()
    const work = await first(db)
    const at = (ago: number) =>
      new UnfinishedWorkRepository(db).amend(work.id, { mark: elsewhere(ago) })
    await at(110_000)
    expect(await work.finish()).toBe('waiting')
    await atWork(db, work.id)
    expect(await work.finish()).toBe('waiting')
    await at(130_000)
    expect(await work.finish()).toBe('taken-back')
  })

  test('that needs a folder is left to the server that has it, which is named', async () => {
    const db = await database()
    const [mine, theirs] = [folder(), folder()].map(ensurePlace) as [string, string]
    const needs = kind({ needsPlace: true })
    expect(() => noteWorkFirst(db, needs, { what: 'an install' })).toThrow('the folder it needs')
    const id = await noteWorkFirst(db, needs, { what: 'an install' }, { place: theirs })
    await new UnfinishedWorkRepository(db).amend(id, { mark: { ...elsewhere(1e9), host: 'web-2' } })
    const did: string[] = []
    expect(await finishWork(db, needs, hands(did), id, { place: mine })).toBe('waiting')
    expect(did).toEqual([])
    expect(await unfinishedSaid(db, [needs as WorkKind], mine)).toEqual([
      'an install isn’t finished. Only the server that began it has the files it needs, on web-2. Start that server, and it will finish it.',
    ])
    expect(await finishWork(db, needs, hands(did), id, { place: theirs })).toBe('taken-back')
  })
})

test('a folder keeps the id it is first given', () => {
  const dir = folder()
  expect(placeOf(dir)).toBeUndefined()
  const place = ensurePlace(dir)
  expect(place).toBeTruthy()
  expect(ensurePlace(dir)).toBe(place)
  expect(placeOf(dir)).toBe(place)
})

describe(`the files of a change of Main (${dialectUnderTest})`, () => {
  const site = (files: Record<string, string>) => {
    const root = folder()
    const at = (key: string) => join(root, key)
    for (const [key, text] of Object.entries(files)) {
      mkdirSync(dirname(at(key)), { recursive: true })
      writeFileSync(at(key), text)
    }
    const dirs: FilesDirs = { schemaDir: at('schema'), componentsDir: at('components') }
    const text = (key: string) => (existsSync(at(key)) ? readFileSync(at(key), 'utf8') : null)
    return { dirs, at, text }
  }
  const change = (more: Partial<MainFiles> = {}): MainFiles => ({
    files: [
      { key: 'components/a.type.ts', before: 'a', after: 'a, longer' },
      { key: 'components/Shop/b.type.ts', before: 'b', after: null },
      { key: 'schema/schema.ts', before: '1.0.0', after: '1.1.0' },
    ],
    gone: ['components/Shop'],
    made: ['components/shop/new'],
    ...more,
  })
  const before = {
    'components/a.type.ts': 'a',
    'components/Shop/b.type.ts': 'b',
    'schema/schema.ts': '1.0.0',
  }
  const finish = async (db: Db, dirs: FilesDirs, work: MainFiles) => {
    const id = await db.transaction((tx) => noteWork(tx, MAIN_FILES, work))
    expect(await filesWaiting(db)).toBe(true)
    return finishWork(db, MAIN_FILES, filesHands({ dirs: () => dirs }), id, { recovered: true })
  }

  test('are put in the folder of whichever server finishes it, a cut off one too', async () => {
    const db = await database()
    const s = site({ ...before, 'components/a.type.ts': 'a, lo' })
    expect(await finish(db, s.dirs, change())).toBe('done')
    expect(s.text('components/a.type.ts')).toBe('a, longer')
    expect(s.text('schema/schema.ts')).toBe('1.1.0')
    expect(existsSync(s.at('components/Shop/b.type.ts'))).toBe(false)
    expect(existsSync(s.at('components/shop/new'))).toBe(true)
    // Again, as a server that stopped before it said so does it.
    expect(await finish(db, s.dirs, change())).toBe('done')
    expect(s.text('components/a.type.ts')).toBe('a, longer')
  })

  test('leave one somebody changed since, and a folder at another version', async () => {
    const db = await database()
    const mine = site({ ...before, 'components/a.type.ts': 'mine' })
    expect(await finish(db, mine.dirs, change())).toBe('done')
    expect(mine.text('components/a.type.ts')).toBe('mine')
    expect(mine.text('schema/schema.ts')).toBe('1.1.0')
    const newer = site({ ...before, 'schema/schema.ts': '2.0.0' })
    expect(await finish(db, newer.dirs, change())).toBe('done')
    expect(newer.text('components/a.type.ts')).toBe('a')
    expect(newer.text('components/Shop/b.type.ts')).toBe('b')
  })

  test('are given to the schema store too, where it has the ones from before', async () => {
    const db = await database()
    const s = site(before)
    const kept = new Map([['schema.ts', '1.0.0']])
    const store = {
      description: 'a test',
      list: async () => [...kept.keys()],
      read: async (key: string) => kept.get(key),
      write: async (key: string, text: string) => void kept.set(key, text),
      remove: async (key: string) => void kept.delete(key),
    }
    const id = await db.transaction((tx) => noteWork(tx, MAIN_FILES, change()))
    const files = filesHands({ dirs: () => s.dirs, store })
    expect(await finishWork(db, MAIN_FILES, files, id, { recovered: true })).toBe('done')
    expect([...kept]).toEqual([['schema.ts', '1.1.0']])
  })

  test('of its own code say the site waits for a restart, though its server stopped', async () => {
    const db = await database()
    const work: MainFiles = {
      files: [{ key: 'site/routes/a.ts', before: null, after: 'a' }],
      code: ['routes/a.ts'],
    }
    const s = site({})
    const own = filesHands({ dirs: () => s.dirs })
    const id = await db.transaction((tx) => noteWork(tx, MAIN_FILES, work))
    const said: string[] = []
    const { steps } = afterFilesHands({
      db,
      nodeId: 'another',
      restartPending: (reason) => void said.push(reason),
    })
    expect(await finishWork(db, MAIN_FILES, { steps: {} }, id, { recovered: true })).toBe('waiting')
    expect(await held(db)).toHaveLength(1)
    await finishWork(db, MAIN_FILES, { steps: { ...own.steps, ...steps } }, id, {
      recovered: true,
    })
    expect(s.text('routes/a.ts')).toBe('a')
    expect(said).toEqual(['routes/a.ts published'])
    expect(await held(db)).toEqual([])
  })

  test('never go outside the site', async () => {
    const db = await database()
    const s = site(before)
    const files = [{ key: 'schema/../../out.ts', before: null, after: 'out' }]
    expect(await finish(db, s.dirs, { files })).toBe('failed')
    expect(existsSync(s.at('../out.ts'))).toBe(false)
  })
})
