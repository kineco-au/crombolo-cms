/**
 * Story 921: `content rollback` gives a page and a Library item every name of the version back: in
 * a workspace here, and on a hosted site with `--profile`, where it is Main's.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const SPRING = ['--workspace', 'Spring']
const json = <T>(ran: Ran): T => {
  expect(ran.code, ran.out + ran.err).toBe(0)
  return JSON.parse(ran.out) as T
}

for (const [where, place, IN] of [
  ['in this folder', folderSite, SPRING],
  ['with --profile', hostedSite, []],
] as const)
  describe(`every name of a version back, ${where} (${dialectUnderTest})`, () => {
    test('a page and a Library item', async () => {
      const { run, inDb } = await place(cleanup, {}, false)
      const { key: motto } = json<{ key: string }>(
        await run(
          'admin',
          ...['content', 'new', 'library:/Motto', '--type', 'quote', '--culture', EN],
          ...['--set', 'words=One', '-o', 'json'],
        ),
      )
      const bulletin = json<{ key: string }>(
        await run('admin', 'content', 'show', `/Bulletin ${EN}`, '-o', 'json'),
      ).key
      for (const [kind, key] of [
        ['document', bulletin],
        ['element', motto],
      ] as const) {
        const ref = kind === 'element' && IN.length > 0 ? `library:${key}` : key
        const inPlace = <T>(work: (repo: DocumentRepository) => Promise<T>) =>
          inDb(async (db) => {
            const all = await new WorkspaceRepository(db).all()
            const spring = all.find((w) => w.name === 'Spring')
            expect(spring !== undefined).toBe(IN.length > 0)
            const repo = new DocumentRepository(db, { kind })
            return work(repo.inWorkspace(spring?.id))
          })
        const names = async () =>
          Object.fromEntries(
            (await inPlace((repo) => repo.byKey(key)))?.variants.map((v) => [v.culture, v.name]) ??
              [],
          )
        const rename = async (culture: string, name: string) =>
          json(
            await run(
              'admin',
              ...['content', 'update', ref, '--culture', culture, '--name', name],
              ...IN,
              ...['-o', 'json'],
            ),
          )
        await rename(EN, 'Spring')
        await rename(DE, 'Frühling')
        const then = await names()
        expect(then).toEqual({ [EN]: 'Spring', [DE]: 'Frühling' })
        const version = String((await inPlace((repo) => repo.versionsHere(key)))[0]?.id)
        // As a save that sends one language alone keeps it.
        await inDb((db) =>
          db.q
            .deleteFrom('content_version_culture_variation')
            .where('version_id', '=', Number(version))
            .where('name', '=', 'Spring')
            .execute(),
        )
        await rename(EN, 'Early')
        await rename(DE, 'Bald')
        const back = ['content', 'rollback', ref, version, ...IN, '-o', 'json']
        expect(await names()).toEqual({ [EN]: 'Early', [DE]: 'Bald' })
        if (IN.length === 0) {
          const refused = await run('admin', ...back, ...SPRING)
          expect(refused.err).toContain('--workspace is for this site')
        }
        json(await run('admin', ...back))
        expect(await names()).toEqual(then)
      }
    })
  })
