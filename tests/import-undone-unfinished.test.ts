/** Story 1322: an import undone before its files were all in is never finished afterwards. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { cpSync, existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { ChangeRepository, ContentTypeRepository, writeKeyValue } from '@crombolo/data'
import { cutShort } from '../packages/server/src/cut-short.ts'
import { finishImports, importsToFinish } from '../packages/server/src/import-finish.ts'
import { revertImport } from '../packages/server/src/revert-import.ts'
import { expectImport } from '../packages/server/src/site-files.ts'
import { beforeUndo, leftOut, type Unfinished } from '../packages/server/src/undo-unfinished.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, V1 } from './support/harness.ts'
import {
  ALL_IN,
  brought,
  broughtPartway,
  bundleOfNow,
  filesOf,
  NONE_IN,
  OURS,
} from './support/import-cut-short.ts'
import { importPublished } from './support/import-published.ts'
import { meanwhile } from './support/stopped-at.ts'

setDefaultTimeout(60_000)
const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

async function ready() {
  const { h, root, close } = await contentSite({}, OURS)
  closing.push(close)
  const { db, config } = h.server
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key
  const saved = (name: string) => ({
    values: [{ alias: 'title', culture: null, segment: null, value: name }],
    variants: [{ culture: null, segment: null, name }],
  })
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    ...saved('Theirs'),
  })
  const page = made.headers.get('umb-generated-resource')
  const named = (name: string) =>
    h.put(`${V1}/document/${page}/update-and-publish`, {
      ...saved(name),
      culturesToPublish: [null],
    })
  await named('Theirs')
  const { bundle, gone } = await bundleOfNow(db)
  closing.push(gone)
  await named('Ours')
  const transfers = join(root, '.crombolo', 'transfer')
  return {
    h,
    bundle,
    /** The site's own file, which no import names. */
    own: () => existsSync(join(root, 'components/content-types/contentPage.tsx')),
    db,
    config,
    named,
    transfers,
    whole: () => brought(db, config, bundle),
    killed: (...at: [('import:committed' | 'import:step')?, number?]) =>
      broughtPartway(db, config, bundle, ...at),
    undo: (run: string, force = true) => revertImport(db, config, run, { nodeId: 'test', force }),
    starts: () => finishImports(db, config),
    waiting: async () => (await importsToFinish(db)).map(({ run }) => run),
    said: () => cutShort(db, config),
    stands: async () => ({
      page: (await h.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${page}`))
        .variants[0]?.name,
      files: filesOf(root),
    }),
  }
}
const ours = { page: 'Ours', files: NONE_IN }
const theirs = { page: 'Theirs', files: ALL_IN }

/** How long an undo waits for others, for the rest of a test. */
function waitsFor(seconds: string): void {
  const before = Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
  closing.push(() => {
    if (before === undefined) delete Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
    else Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = before
  })
  Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = seconds
}

/** Runs `then` as a request of its own at the `nth` step of what `work` puts in. */
async function atStep<T>(nth: number, then: () => Promise<void>, work: () => Promise<T>) {
  const outside = AsyncLocalStorage.snapshot()
  let times = 0
  const over = atStopPoints(async (at) => {
    if (at === 'import:step' && ++times === nth) await outside(then)
  })
  try {
    return await work()
  } finally {
    over()
  }
}

describe('what an undo of an import does first (story 1322)', () => {
  const noted = { noted: true, atWork: false, swaps: true, begun: false, swapped: false }
  const CASES: Array<[string, Partial<Unfinished>, ReturnType<typeof beforeUndo>]> = [
    ['one that is whole', { noted: false }, 'whole'],
    ['one that is whole, its folder still marked', { noted: false, atWork: true }, 'whole'],
    ['one somebody is finishing', { atWork: true }, 'wait'],
    ['one between two states that somebody is at', { atWork: true, begun: true }, 'wait'],
    ['one with none of its files in', {}, 'clear'],
    ['one between two states', { begun: true }, 'swap'],
    ['one whose folders are in, and its code isn’t', { begun: true, swapped: true }, 'clear'],
    ['one with code alone, begun', { swaps: false, begun: true }, 'clear'],
  ]
  for (const [name, over, expected] of CASES)
    test(`${name}: ${expected}`, () => expect(beforeUndo({ ...noted, ...over })).toBe(expected))

  const whole = { swaps: true, swapped: true, code: true, coded: true, siteData: false }
  const LEFT: Array<[string, Parameters<typeof leftOut>[0], boolean]> = [
    ['its folder isn’t here', undefined, true],
    ['all in', whole, false],
    ['its folders aren’t in', { ...whole, swapped: false }, true],
    ['its code isn’t in', { ...whole, coded: false }, true],
    ['it has no files', { ...whole, swaps: false, swapped: false, code: false }, false],
    ['its site data may not be in', { ...whole, siteData: true }, true],
  ]
  for (const [name, of, expected] of LEFT)
    test(`something was left out, ${name}: ${expected}`, () => expect(leftOut(of)).toBe(expected))
})

describe(`an import undone before its files are in (${dialectUnderTest}, story 1322)`, () => {
  for (const folder of ['gone', 'here', 'away, and back after'] as const)
    test(`its folder ${folder}: health names it no longer, and a start puts nothing in`, async () => {
      const s = await ready()
      const run = await s.killed()
      const away = `${s.transfers}-away`
      if (folder === 'gone') rmSync(s.transfers, { recursive: true, force: true })
      if (folder === 'away, and back after') renameSync(s.transfers, away)
      expect((await s.undo(run)).runId).toBeString()
      expect(await s.said()).toEqual([])
      if (folder === 'away, and back after') {
        rmSync(s.transfers, { recursive: true, force: true })
        renameSync(away, s.transfers)
      }
      expect(await s.starts()).toEqual([])
      expect(await s.stands()).toEqual(ours)
      expect(await s.said()).toEqual([])
      if (folder === 'gone') return
      const kept = readdirSync(join(s.transfers, run))
      for (const staged of ['next', 'code-next', 'importing.json'])
        expect(kept).not.toContain(staged)
      expect(await s.starts()).toEqual([])
      expect(await s.stands()).toEqual(ours)
    })

  for (const nth of [1, 2, 3, 4, 5, 6, 7, 8])
    test(`stopped at step ${nth} of its files, all it had put in is taken out`, async () => {
      const s = await ready()
      const run = await s.killed('import:step', nth)
      expect((await s.undo(run)).runId).toBeString()
      expect(await s.stands()).toEqual(ours)
      expect(await s.starts()).toEqual([])
      expect(await s.stands()).toEqual(ours)
      expect(await s.said()).toEqual([])
    })

  test('one that is whole is undone as before, and brought back with its files', async () => {
    const s = await ready()
    const run = await s.whole()
    expect(await s.stands()).toEqual(theirs)
    const undone = await s.undo(run)
    expect([await s.stands(), await s.waiting()]).toEqual([ours, []])
    expect(await s.starts()).toEqual([])
    const again = await s.undo(undone.runId as string)
    expect(again.files?.filesMissing).toBeUndefined()
    expect(await s.stands()).toEqual(theirs)
  })

  test('undoing the undo brings its content back, says its files never went in, and it can be imported again', async () => {
    const s = await ready()
    const run = await s.killed()
    const undone = await s.undo(run)
    expect(undone.files?.filesMissing).toBeUndefined()
    const again = await s.undo(undone.runId as string)
    expect(again.files?.filesMissing).toBe(
      `Not all files of the import ${run} went in before it was reverted. Import the package again to put them in.`,
    )
    expect(await s.stands()).toEqual({ page: 'Theirs', files: NONE_IN })
    expect(await s.starts()).toEqual([])
    await s.whole()
    expect(await s.stands()).toEqual(theirs)
  })

  test('an undo that is refused leaves it to be finished', async () => {
    const s = await ready()
    const run = await s.killed()
    await s.named('Since')
    const refused = await s.undo(run, false)
    expect([refused.runId, refused.check.findings.length > 0]).toEqual([undefined, true])
    expect(await s.waiting()).toEqual([run])
    expect(await s.starts()).toEqual([run])
    expect(await s.stands()).toEqual({ ...theirs, page: 'Since' })
  })

  /** Undoes runs as 0.117 did: the content goes back, and the import's note and folder stay. */
  const undoneBefore = async (s: Awaited<ReturnType<typeof ready>>, run: string, times: number) => {
    const ours = () =>
      s.db.q.selectFrom('key_value').selectAll().where('key', 'like', 'Crombolo.Import%').execute()
    const [note, ...more] = await ours()
    if (!note || more.length > 0) throw new Error('It is to have one note.')
    const kept = `${s.transfers}-kept`
    closing.push(() => rmSync(kept, { recursive: true, force: true }))
    cpSync(s.transfers, kept, { recursive: true })
    let of = run
    for (let n = 0; n < times; n++) of = (await s.undo(of)).runId as string
    for (const { key } of await ours())
      await s.db.q.deleteFrom('key_value').where('key', '=', key).execute()
    await writeKeyValue(s.db, note.key, note.value as string)
    rmSync(s.transfers, { recursive: true, force: true })
    renameSync(kept, s.transfers)
    expect(await s.waiting()).toEqual([run])
  }

  for (const folder of ['here', 'gone'] as const)
    test(`one undone on 0.117, its folder ${folder}, is cleared by the next start, which puts nothing in`, async () => {
      const s = await ready()
      const run = await s.killed()
      await undoneBefore(s, run, 1)
      if (folder === 'gone') rmSync(s.transfers, { recursive: true, force: true })
      expect(await s.starts()).toEqual([])
      expect([await s.stands(), await s.waiting(), await s.said()]).toEqual([ours, [], []])
    })

  for (const [name, times] of [
    ['not undone', 0],
    ['undone, and that undone since', 2],
  ] as const)
    test(`one cut short on 0.117 and ${name} is still finished`, async () => {
      const s = await ready()
      const run = await s.killed()
      await undoneBefore(s, run, times)
      expect(await s.starts()).toEqual([run])
      expect([await s.stands(), await s.waiting()]).toEqual([theirs, []])
    })

  test('one that goes into a workspace has the folders of an earlier one put in first', async () => {
    const s = await ready()
    await s.killed('import:step', 4)
    expect(s.own()).toBe(false)
    await giveAdminsInstallCode(s.h)
    await importPublished(s.h, {
      ...{ bundle: s.bundle, installTemplates: true, installCode: true, replaceFiles: true },
      ...{ resolveAll: 'take-bundle', backupTaken: true },
    })
    expect(s.own()).toBe(true)
    expect(filesOf(s.h.server.config.siteDir)).toMatchObject({
      'components/parts/shown.tsx': ALL_IN['components/parts/shown.tsx'],
    })
  })

  for (const how of ['a start', 'its undo'] as const)
    test(`an import declared since is still awaited after ${how} puts its folders in`, async () => {
      const s = await ready()
      const run = await s.killed('import:step', 4)
      const declared = await expectImport(s.db, 'another-bundle', 'test')
      if (how === 'a start') await s.starts()
      else await s.undo(run)
      expect(await s.waiting()).toEqual([])
      expect(await new ChangeRepository(s.db).expected()).toMatchObject({
        id: declared,
        bundleId: 'another-bundle',
      })
    })

  test('one that can’t be finished is left for the next to try, and can be undone', async () => {
    const s = await ready()
    const run = await s.killed()
    const fails = async () => {
      throw new Error('no room left')
    }
    await expect(meanwhile('import:step', fails, s.starts)).rejects.toThrow('no room left')
    expect((await s.undo(run)).runId).toBeString()
    expect(await s.stands()).toEqual(ours)
  })
})

describe(`an import finished in the moment it is undone (${dialectUnderTest}, story 1322)`, () => {
  for (const [when, nth] of [
    ['has the lock', 1],
    ['installs its code', 7],
  ] as const)
    test(`a server that ${when} is waited for, and its files are taken out`, async () => {
      const s = await ready()
      const run = await s.killed()
      let undo: ReturnType<typeof s.undo> | undefined
      const begins = async () => {
        undo = s.undo(run)
        undo.catch(() => {})
        await Bun.sleep(600)
      }
      expect(await atStep(nth, begins, s.starts)).toEqual([run])
      expect((await undo)?.runId).toBeString()
      expect([await s.stands(), await s.waiting()]).toEqual([ours, []])
    })

  test('one that installs its code for longer is busy: nothing is undone, and it can be after', async () => {
    const s = await ready()
    const run = await s.killed()
    waitsFor('1')
    let said: unknown
    const undone = async () => {
      said = await s.undo(run).then(
        () => 'undone',
        (error: Error) => error.message,
      )
    }
    expect(await atStep(7, undone, s.starts)).toEqual([run])
    expect(said).toBe('Someone else is changing this content right now. Try again in a moment.')
    expect([await s.stands(), await s.waiting()]).toEqual([theirs, []])
    expect((await s.undo(run)).runId).toBeString()
    expect(await s.stands()).toEqual(ours)
  })

  for (const point of ['revert:committed', 'revert:step'] as const)
    test(`an undo that is first, at ${point}, leaves a server nothing to put in`, async () => {
      const s = await ready()
      const run = await s.killed()
      let finishing: Promise<string[]> | undefined
      const begins = async () => {
        finishing = s.starts()
        finishing.catch(() => {})
        await Bun.sleep(300)
      }
      await meanwhile(point, begins, () => s.undo(run))
      expect(await finishing).toEqual([])
      expect([await s.stands(), await s.waiting()]).toEqual([ours, []])
      expect(existsSync(join(s.transfers, run, 'next'))).toBe(false)
    })
})
