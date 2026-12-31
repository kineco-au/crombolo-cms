/**
 * Story 887: `crombolo` run by someone limited to one language, naming none: refused with how to
 * name theirs, nothing changed, in a site's own folder and on a hosted one.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { timesInMain } from './support/main-draft.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const PAGE = `/Bulletin ${EN}`
const ITEM = 'library:/Motto'
const german = ['--culture', DE]
const SOON = '2099-01-01T09:00'
const ok = (ran: Ran) => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return ran.out
}
const refused = (ran: Ran, what: string) => {
  expect(ran.code, `${what}: ${ran.out}${ran.err}`).toBe(ERROR_KINDS.refused.exitCode)
  expect(ran.err, what).toContain('Name a language.')
  expect(ran.err, what).toContain(`Name one with --culture: ${DE}.`)
}
const content = (...args: string[]) => ['content', ...args]

/** A Library item in both languages. */
async function withItem({ run }: Place) {
  ok(await run('admin', ...content('new', ITEM, '--type', 'quote', '--set', 'words=One')))
  ok(await run('admin', ...content('update', ITEM, ...german, '--name', 'Motto')))
  ok(await run('admin', ...content('publish', ITEM)))
}

for (const [where, open] of Object.entries({
  'in this folder': folderSite,
  'with --profile': hostedSite,
}))
  describe(`no language named, ${where} (${dialectUnderTest})`, () => {
    test('is refused, saying how to name one, and changes nothing', async () => {
      const place = await open(cleanup, {})
      const { run, live, draft } = place
      await withItem(place)
      const before = [await live(), await draft()]
      for (const args of [content('unpublish', PAGE), content('unpublish', ITEM)])
        refused(await run('german', ...args), args.join(' '))
      expect([await live(), await draft()]).toEqual(before)

      const { key } = JSON.parse(ok(await run('admin', ...content('show', PAGE, '-o', 'json'))))
      await place.inDb(async (db) => {
        for (const culture of [EN, DE]) await timesInMain(db, key, { at: SOON, culture })
      })
      refused(await run('german', ...content('unschedule', PAGE)), 'unschedule')
      expect(ok(await run('admin', ...content('unschedule', PAGE, '--dry-run')))).toContain(
        new Date(SOON).toISOString(),
      )

      const there = ['--workspace', 'Spring']
      refused(await run('german', ...content('unpublish', PAGE, ...there)), 'there')
      ok(await run('german', ...content('unpublish', PAGE, ...german, ...there)))
      for (const [does, ...more] of [
        ['bring-back'],
        ['publish'],
        ['publish', '--dry-run'],
        ['publish', '--descendants'],
      ] as const)
        refused(await run('german', ...content(does, PAGE, ...more, ...there)), does)
      ok(await run('german', ...content('bring-back', PAGE, ...german, ...there)))
    })

    test('and theirs named goes ahead', async () => {
      const place = await open(cleanup, {})
      const { run, live } = place
      await withItem(place)
      for (const args of [
        content('publish', PAGE, ...german),
        content('unschedule', PAGE, ...german),
        content('unpublish', PAGE, ...german),
        content('unpublish', ITEM, ...german),
        content('publish', ITEM, ...german),
      ])
        ok(await run('german', ...args))
      expect((await live())[`title@${EN}`]).toBe('Hello')
    })
  })

test('a version brought back and published takes only their language live', async () => {
  const { run, live, draft } = await hostedSite(cleanup, {}, false)
  const { key } = JSON.parse(ok(await run('admin', ...content('show', PAGE, '-o', 'json'))))
  ok(await run('admin', ...content('update', PAGE, '--culture', EN, '--set', 'title=Later')))
  ok(await run('german', ...content('update', PAGE, ...german, '--set', 'title=Neu')))
  const { versions } = JSON.parse(ok(await run('admin', ...content('history', key, '-o', 'json'))))
  const before = [await live(), await draft()]
  const back = content('rollback', key, versions.at(-1).id)
  const whole = await run('german', ...back)
  expect(whole.code, whole.out).toBe(ERROR_KINDS.refused.exitCode)
  expect(whole.err).toContain('Restore your own languages alone.')
  expect([await live(), await draft()]).toEqual(before)
  ok(await run('german', ...back, ...german))
  expect(await live()).toMatchObject({ [`title@${EN}`]: 'Later', [`title@${DE}`]: 'Hallo' })
})
