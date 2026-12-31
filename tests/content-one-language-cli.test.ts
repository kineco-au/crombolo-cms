/**
 * Story 862: `content update` and `content block …` change the language they name alone, in a
 * site's own folder and on a hosted one, and it goes live alone with their workspace.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const PAGE = `/Bulletin ${EN}`
const german = ['--culture', DE]
const json = ['-o', 'json']
const update = (...more: string[]) => ['content', 'update', PAGE, ...more]
const block = (does: string, ...more: string[]) => ['content', 'block', does, PAGE, 'own', ...more]
const ok = (ran: Ran) => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return ran.out
}

const PLACES = { 'in this folder': folderSite, 'with --profile': hostedSite }

for (const [where, open] of Object.entries(PLACES))
  describe(`one language, ${where} (${dialectUnderTest})`, () => {
    test('goes live alone, changed by someone who has that one', async () => {
      const { run, live, draft } = await open(cleanup, {}, false)
      for (const args of [
        update('--set', 'title=Moin', ...german, ...json),
        block('add', '--type', 'quote', '--alias', 'two', ...german, ...json),
        block('move', 'two', '--first', ...german, ...json),
        block('update', 'two', '--set', 'words=Zwei', ...german, ...json),
        block('remove', 'one', ...german, ...json),
      ])
        expect(JSON.parse(ok(await run('german', ...args))), args.join(' ')).toMatchObject({
          changed: true,
        })
      const now = await live()
      expect(now).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Moin' })
      expect(JSON.stringify(now[`own@${DE}`])).toContain('Zwei')
      expect(JSON.stringify(now[`own@${EN}`])).toContain('One')

      const before = await draft()
      for (const args of [
        update('--culture', EN, '--set', 'title=x'),
        update('--set', 'title=x'),
        block('remove', 'one', '--culture', EN),
      ]) {
        const refused = await run('german', ...args)
        expect(refused.code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
        expect(refused.err).toContain('You may not do that to this page.')
      }
      expect(await draft()).toEqual(before)

      ok(await run('admin', ...update('--set', 'footer=New')))
      expect((await live()).footer).toBe('New')
    })

    test('is changed alone in a workspace, and goes live alone with it', async () => {
      const { run, live, draft } = await open(cleanup, {})
      const there = [...german, '--workspace', 'Spring', ...json]
      for (const args of [
        update('--set', 'title=Neu', ...there),
        block('add', '--type', 'quote', '--alias', 'two', ...there),
        block('move', 'two', '--first', ...there),
        block('update', 'two', '--set', 'words=Zwei', ...there),
        block('remove', 'one', ...there),
      ])
        expect(JSON.parse(ok(await run('german', ...args))), args.join(' ')).toMatchObject({
          changed: true,
          workspace: 'Spring',
        })
      const refused = await run('german', ...update('--set', 'title=x', '--workspace', 'Spring'))
      expect(refused.err).toContain('You may not do that to this page.')
      expect((await draft())[`title@${DE}`]).toBe('Hallo')
      ok(await run('admin', 'workspace', 'publish', 'Spring', '--yes'))
      const now = await live()
      expect(now).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Neu' })
      expect(JSON.stringify(now[`own@${DE}`])).toContain('Zwei')
      expect((await draft())[`title@${EN}`]).toBe('English draft')
    })
  })
