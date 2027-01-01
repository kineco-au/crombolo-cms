/**
 * Story 1322: an import that was cut short and never finished is a change another site can take,
 * and it names only the files that it put in.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { StopPoint } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { finishImports, importsToFinish } from '../packages/server/src/import-finish.ts'
import { revertImport } from '../packages/server/src/revert-import.ts'
import { type NamedFile, wentIn } from '../packages/server/src/undo-unfinished.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import {
  ALL_IN,
  brought,
  broughtPartway,
  bundleOfNow,
  filesOf,
} from './support/import-cut-short.ts'
import { type TwoCopies, twoCopies } from './support/two-copies.ts'

setDefaultTimeout(60_000)

const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

describe('whether a file that an import names went in (story 1322)', () => {
  const file: NamedFile = {
    ...{ part: 'code', folder: true, listed: true, done: false, left: 'theirs', now: 'ours' },
  }
  const CASES: Array<[string, Partial<NamedFile>, boolean]> = [
    ['through with its part', { done: true }, true],
    ['the site listed the files', { part: 'files' }, true],
    [
      'it is as the import left it, and the later one put it there',
      { now: 'theirs', later: true },
      false,
    ],
    ['through with its part, and the later one put another', { done: true, later: true }, true],
    ['code isn’t in as the files are listed', {}, false],
    ['it is as the import left it', { now: 'theirs' }, true],
    ['the import took it away, and it is gone', { left: null, now: null }, true],
    ['the import never got to noting it', { left: undefined, now: null }, false],
    ['its folder gone, code that is here', { folder: false, left: undefined }, true],
    ['its folder gone, code that isn’t here', { folder: false, left: undefined, now: null }, false],
    ['its folder gone, before its files were listed', { folder: false, listed: false }, false],
  ]
  for (const [name, over, expected] of CASES)
    test(`${name}: ${expected}`, () => expect(wentIn({ ...file, ...over })).toBe(expected))
})

const inSite = (path: string) => path.replace(/^code\//, '')
/** The import's own files that a change names, whether it carries them or leaves them out. */
const named = (change: ChangeBundle) =>
  [...change.files.map(({ path }) => path), ...(change.leftOut ?? []).map(inSite)]
    .filter((path) => path in ALL_IN)
    .sort()

async function begun() {
  const copies: TwoCopies = await twoCopies()
  closing.push(() => copies.close())
  const { first, second } = copies
  await giveAdminsInstallCode(second.h)
  const { db, config } = first.h.server
  const { bundle, gone } = await bundleOfNow(db)
  closing.push(gone)
  return {
    ...{ db, config, bundle, copies },
    cut: (point?: StopPoint, nth?: number) => broughtPartway(db, config, bundle, point, nth),
    here: () => filesOf(first.root),
    /** The site's own file, which no import names. */
    own: () => existsSync(join(first.root, 'components/content-types/contentPage.tsx')),
    there: () => filesOf(second.root),
    folderGone: () =>
      rmSync(join(first.root, '.crombolo', 'transfer'), { recursive: true, force: true }),
    asked: (run: string) =>
      first.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes/${run}/bundle`, {
          headers: { cookie: first.h.cookie() },
        }),
      ),
    /** Takes the change of a run, with nothing in its way. */
    async taken(run: string) {
      const taken = await copies.takeFrom(`changes/${run}/bundle`)
      expect(taken).toMatchObject({ status: 200, conflicts: [] })
      return taken.change
    },
  }
}

/** The changes made after this one, oldest first. */
async function changesSince(db: Db, run: string): Promise<string[]> {
  const rows = await db.q
    .selectFrom('content_transfer_run')
    .select('id')
    .orderBy('started_at')
    .execute()
  const ids = rows.map(({ id }) => String(id))
  return ids.slice(ids.indexOf(run) + 1)
}

const isIn = (files: Record<string, string | null>) =>
  Object.keys(ALL_IN)
    .filter((path) => files[path] === ALL_IN[path])
    .sort()

describe(`an import that was cut short, taken by another site (${dialectUnderTest}, story 1322)`, () => {
  test('one still to finish is refused, saying so, and given once it is whole', async () => {
    const { db, config, cut, asked, taken } = await begun()
    const run = await cut()
    const refused = await asked(run)
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      code: 'import-not-finished',
      title: 'This import is still being finished, so it cannot be moved yet',
    })
    expect(await finishImports(db, config)).toEqual([run])
    expect(named(await taken(run))).toEqual(Object.keys(ALL_IN).sort())
  })

  const STOPS: Array<[string, StopPoint, number]> = [
    ['before its files', 'import:committed', 1],
    ...[2, 4, 6, 8, 10, 12].map((nth): [string, StopPoint, number] => [
      `at step ${nth}`,
      'import:step',
      nth,
    ]),
  ]
  for (const [name, point, nth] of STOPS)
    for (const folder of ['here', 'gone'])
      test(`cleared by a later one, stopped ${name}, its folder ${folder}`, async () => {
        const { db, config, bundle, cut, here, there, folderGone, taken, own, copies } =
          await begun()
        const run = await cut(point, nth)
        const were = here()
        if (folder === 'gone') folderGone()
        const later = await brought(db, config, bundle)
        expect(await importsToFinish(db)).toEqual([])
        expect(here()).toEqual(ALL_IN)

        const first = named(await taken(run))
        if (folder === 'here')
          expect(first).toEqual(
            // Stopped as its folders were being swapped, they are swapped in whole before the later one.
            ['at step 2', 'at step 4'].includes(name)
              ? Object.keys(ALL_IN)
                  .filter((path) => path.startsWith('components/'))
                  .sort()
              : isIn(were).filter((path) => first.includes(path)),
          )
        else expect(first.filter((path) => were[path] === null)).toEqual([])
        // What went in and was never listed is a change of its own, before the later import.
        const since = await changesSince(db, run)
        expect(since.at(-1)).toBe(later)
        // Stopped with the site's folder away, and what was in it deleted: the next site is told.
        const lost = name === 'at step 4' && folder === 'gone'
        expect(own()).toBe(!lost)
        if (lost) {
          const [outside] = since
          const refused = await copies.takeFrom(`changes/${outside}/bundle`)
          expect(refused.status).toBe(409)
          expect(refused.conflicts.join()).toContain('was removed')
          return
        }
        const all = new Set(first)
        for (const id of since) for (const path of named(await taken(id))) all.add(path)
        expect([...all].sort()).toEqual(Object.keys(ALL_IN).sort())
        for (const path of Object.keys(ALL_IN).filter((each) => each.startsWith('components/')))
          expect(there()[path]).toBe(ALL_IN[path] as string)
      })

  test('one undone before its files were in names none, and its undo is taken too', async () => {
    const { db, config, copies, cut, there, taken } = await begun()
    const before = there()
    const run = await cut()
    await revertImport(db, config, run, { nodeId: 'test', force: true })
    expect(named(await taken(run))).toEqual([])
    const [undo] = await copies.again()
    expect(undo && named(undo)).toEqual([])
    expect(there()).toEqual(before)
  })
})
