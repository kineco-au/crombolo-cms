/**
 * Story 1064: an import's undo killed between its content and its files, at each step, is finished
 * by the next start, or by the same command again. Each kill is of a process of its own.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  connect,
  currentSchemaState,
  type Db,
  DictionaryRepository,
  TransferRunRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  dictionaryToUdt,
  extractTarball,
  installBundleContent,
  mediaStoreFor,
  writeDictionaryUdt,
} from '@crombolo/server'
import { damageOf } from '@crombolo/server/content-commands'
import { noteWritten, textHash } from '../packages/server/src/written-files.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { replacedDirectly } from './support/direct-import.ts'
import { signedInServer } from './support/harness.ts'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'
import { otherSite, shelved, siteOf } from './support/replaced-site.ts'
import { writeFiles } from './support/schema-files.ts'
import { BULLETIN, bulletinLive, EN } from './support/two-languages.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(600_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const word = (name: string, value: string) => ({
  key: crypto.randomUUID(),
  name,
  parentKey: null,
  translations: [{ isoCode: EN, translation: value }],
})
const wordsIn = async (db: Db) =>
  (await new DictionaryRepository(db).all())
    .map(({ name, translations }) => [name, translations.map((t) => t.translation)])
    .toSorted()

const MEDIA = 'kept/picture.txt'

/** A site another site's file has replaced, its server stopped: its types, words, media and code are the file's. */
async function replacedSite() {
  const { file, key } = await otherSite(cleanup)
  const folder = mkdtempSync(join(process.cwd(), 'output', 'cut-short-'))
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }))
  const given: Partial<CromboloConfig> = {
    sqliteFile: join(folder, 'site.sqlite'),
    mediaDir: join(folder, 'media'),
    trustedKeys: [{ name: 'Other', publicKey: key }],
  }
  const site = await contentSite(given, BULLETIN)
  cleanup.push(site.close)
  const { db, config } = site.h.server
  await bulletinLive(db, config, false)
  await shelved(db)
  await new DictionaryRepository(db).create(word('Greeting', 'Hello'))
  const media = await mediaStoreFor(config)
  await media.put(MEDIA, new TextEncoder().encode('before'))
  writeFiles(site.root, { 'lib/changed.ts': 'export const at = "before"\n' })

  const way = {
    dir: site.root,
    inDb: async <T>(work: (db: Db) => Promise<T>) => {
      const own = await connect({ dialect: config.dialect, file: config.sqliteFile })
      try {
        return await work(own)
      } finally {
        await own.close()
      }
    },
  }
  const look = async () => ({
    ...(await siteOf(way)),
    words: await way.inDb(wordsIn),
    media: new TextDecoder().decode(await (await media.get(MEDIA))?.bytes()),
    code: ['changed', 'made'].map((name) => {
      const at = join(site.root, 'lib', `${name}.ts`)
      return existsSync(at) ? readFileSync(at, 'utf8') : null
    }),
  })
  const before = await look()

  const unpacked = join(folder, 'unpacked')
  mkdirSync(unpacked)
  await extractTarball(file, unpacked)
  const done = await installBundleContent(db, config, {
    installTemplates: true,
    bundle: unpacked,
    replace: 'replace',
    backupTaken: true,
  })
  expect(done.problems).toEqual([])
  const run = done.runId as string
  await new DictionaryRepository(db).create(word('Farewell', 'Bye'))
  // What an import that brought media and code leaves in its folder.
  const kept = join(site.root, '.crombolo', 'transfer', run)
  writeFiles(kept, {
    [`media/${MEDIA}`]: 'before',
    'code/lib/changed.ts': 'export const at = "before"\n',
    'code.json': JSON.stringify({
      files: [
        { path: 'lib/changed.ts', action: 'overwrite' },
        { path: 'lib/made.ts', action: 'create' },
      ],
      installed: false,
    }),
    'dictionary-left.udt': writeDictionaryUdt(await dictionaryToUdt(new DictionaryRepository(db))),
  })
  noteWritten(kept, 'code', {
    'lib/changed.ts': {
      before: textHash('export const at = "before"\n'),
      after: textHash('export const at = "after"\n'),
    },
    'lib/made.ts': { before: null, after: textHash('export const made = true\n') },
  })
  await media.put(MEDIA, new TextEncoder().encode('after'))
  writeFiles(site.root, {
    'lib/changed.ts': 'export const at = "after"\n',
    'lib/made.ts': 'export const made = true\n',
  })
  const { version, revision } = await currentSchemaState(db)
  Object.assign(site.h.server.schema.nodeState, { version, revision })
  await site.h.db.close()
  const after = await look()
  expect(after.types).not.toContain('bulletin')

  const noted = join(folder, 'config.json')
  writeFileSync(noted, JSON.stringify(config))
  return {
    ...way,
    config,
    run,
    before,
    after,
    look,
    /** Undoes `of` in a process killed at the point; false where it got to the end. */
    async killed(of: string, point: string, nth: number): Promise<boolean> {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'support', 'stops-reverting.ts'),
          ...[noted, of, point, String(nth)],
        ],
        { stdout: 'pipe', stderr: 'pipe', env: { ...process.env } },
      )
      const [out, err] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ])
      await child.exited
      if (child.signalCode === 'SIGKILL') return true
      expect(out, err).toContain('It was not stopped.')
      return false
    },
    /** The run that undoes the one named. */
    undoOf: (of: string) =>
      way.inDb(async (db) => {
        const found = (await new TransferRunRepository(db).recent(50)).find(
          (one) => one.revertsRunId === of,
        )
        return found?.id as string
      }),
    /** Starts the site again, asks it for a page and looks for damage. */
    async started() {
      const h = await signedInServer({ keepDatabase: true, config: { ...config } })
      try {
        expect((await h.call('/umbraco/')).status).toBeLessThan(500)
        await expectUndamaged(h)
      } finally {
        await h.db.close()
      }
    },
  }
}

describe(`an undo cut short (${dialectUnderTest}, story 1064)`, () => {
  test('killed once its content is back, `content check` names the page without its type, and a start finishes it', async () => {
    const site = await replacedSite()
    expect(await site.killed(site.run, 'revert:committed', 1)).toBe(true)
    const { findings } = await site.inDb((db) => damageOf(db, site.config))
    expect(
      findings.filter(({ kind }) => kind === 'type-gone').map(({ item }) => item.name),
    ).toContainEqual(expect.stringMatching(/^Bulletin/))
    await site.started()
    expect(await site.look()).toEqual(site.before)
  })

  test('killed at every step of it, and of undoing it again, a start finishes it', async () => {
    const site = await replacedSite()
    let last = site.run
    let steps = 0
    for (let nth = 1; ; nth++) {
      const stopped: boolean[] = []
      for (const there of [site.before, site.after]) {
        stopped.push(await site.killed(last, 'revert:step', nth))
        last = await site.undoOf(last)
        await site.started()
        expect(await site.look(), `step ${nth}`).toEqual(there)
      }
      if (!stopped.includes(true)) break
      steps = nth
    }
    expect(steps).toBeGreaterThan(5)
    // What each side kept is still whole.
    expect(readdirSync(join(site.dir, '.crombolo', 'transfer'))).toContain(site.run)
  })
})

describe('`crombolo site revert` cut short (story 1064)', () => {
  for (const given of ['the run', '--last'])
    test(`run again with ${given}, it finishes and says so, and undoes nothing else`, async () => {
      const { file } = await otherSite(cleanup)
      const place = await folderSite(cleanup, {}, false)
      await place.inDb(shelved)
      const way = { dir: place.here.dir, inDb: place.inDb }
      const first = await siteOf(way)
      const runs: string[] = []
      for (const _ of [1, 2]) {
        runs.push(await place.inDb((db) => replacedDirectly(db, place.here.config, file)))
        if (runs.length === 1) {
          const back = await place.run('admin', 'site', 'revert', runs[0] as string)
          expect(back.code, back.err).toBe(0)
        }
      }
      const run = runs[1] as string
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'support', 'stops-command.ts'),
          ...['revert:step', '3', 'site', 'revert', run],
        ],
        { cwd: place.here.dir, env: place.here.env(), stdout: 'pipe', stderr: 'pipe' },
      )
      const said = await new Response(child.stderr).text()
      await child.exited
      expect(child.signalCode, said).toBe('SIGKILL')

      const count = () =>
        place.inDb(async (db) => (await new TransferRunRepository(db).recent(50)).length)
      const before = await count()
      const again = await place.run('admin', 'site', 'revert', given === '--last' ? '--last' : run)
      expect(again.code, again.err).toBe(0)
      expect(`${again.out}${again.err}`).toContain(
        `Finished the revert of ${run}, which was cut short.`,
      )
      expect(await count()).toBe(before)
      expect(await siteOf(way)).toEqual(first)
    })
})
