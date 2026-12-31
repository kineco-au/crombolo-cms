/** Files that wait for a change of Main already saved: no sync reads them, and a start goes on without them (story 1097). */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  appendFileSync,
  chmodSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  LanguageRepository,
  Locks,
  UnfinishedWorkRepository,
  updateSchemaStateHash,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { upgradeFix, upgradeRun } from '../packages/cli/src/operations/commands.ts'
import { writeLanguagesFile } from '../packages/server/src/adapters/workspace-languages.ts'
import { cutShort } from '../packages/server/src/cut-short.ts'
import { copyDefinitions } from '../packages/server/src/definition-copy.ts'
import { finishWork, noteWork } from '../packages/server/src/journal.ts'
import { filesHands, MAIN_FILES } from '../packages/server/src/main-files.ts'
import { syncSchemaDirectory, watchSchema } from '../packages/server/src/schema.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { meanwhile } from './support/stopped-at.ts'
import { stoppable } from './support/stops.ts'

setDefaultTimeout(600_000)
const cleanup: Cleanup = []
afterAll(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** Two processes at once, where the server asked is still up: `Schema` holds nothing between them. */
const sqliteOnly = test.skipIf(dialectUnderTest !== 'sqlite')
const TYPE = 'components/content-types/contentPage.type.ts'
const language = (isoCode: string, name: string) => ({
  isoCode,
  name,
  isDefault: false,
  isMandatory: false,
  fallbackIsoCode: null,
})
const danish = language('da-DK', 'Danish')
const swedish = language('sv-SE', 'Swedish')

/** Story 1268: a page is a 404 for a moment on a server beside, once its type is changed. */
let missed = 0

const visited = async (h: Harness) => {
  const ask = () => h.server.fetch(new Request('http://localhost/'))
  let answer = await ask()
  for (let n = 0; n < 50 && answer.status === 404; n++) {
    missed++
    await Bun.sleep(100)
    answer = await ask()
  }
  const page = await answer.text()
  return /<main>(.*?)<\/main>/.exec(page)?.[1] ?? `${answer.status} ${page.slice(0, 600)}`
}

for (const beside of [false, true])
  describe(`files that wait (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1097)`, () => {
    const site = async (config: Partial<CromboloConfig> = {}) => {
      missed = 0
      const s = await stoppable(
        cleanup,
        beside,
        {
          'components/content-types/contentPage.tsx': `export default ({ model }) => <main>{model.text('headline') || 'No heading'}</main>\n`,
        },
        { schemaWritable: true, ...config },
      )
      const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
      const made = await s.h.post(`${V1}/document`, {
        documentType: { id: type },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
      const page = made.headers.get('umb-generated-resource')
      await s.h.put(`${V1}/document/${page}/publish`, { publishSchedules: [] })
      expect((await s.h.post(`${V1}/language`, danish)).status).toBeLessThan(300)
      const text = (path: string) => readFileSync(join(s.root, path), 'utf8')
      /** What a visitor, the database and the files each have. */
      const seen = async (h: Harness) => ({
        page: await visited(h),
        field: (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.properties
          .map(({ alias }) => alias)
          .find((alias) => /^(title|headline)$/.test(alias)),
        fieldInFile: /headline: /.test(text(TYPE)) ? 'headline' : 'title',
        danish: (await new LanguageRepository(h.server.db).byIso('da-DK')) !== undefined,
        danishInFile: text('schema/languages.ts').includes('da-DK'),
        noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
      })
      const stopped = async (method: string, path: string, body?: unknown) =>
        expect(
          await s.killed({ point: 'definitions:committed', requests: [{ method, path, body }] }),
          s.answered(),
        ).toBe(true)
      const sync = () =>
        s.inDb((db) =>
          syncSchemaDirectory(db, s.config, {
            nodeId: 'late',
            revision: s.config.schemaRevision,
          }),
        )
      /** The deletion of Danish committed at once by a server that is gone, which held no lock. */
      const landed = () =>
        s.inDb(async (db) => {
          const kept = (await new LanguageRepository(db).all())
            .filter(({ isoCode }) => isoCode !== 'da-DK')
            .map(({ cultureName: name, ...language }) => ({ ...language, name }))
          const before = text('schema/languages.ts')
          const after = writeLanguagesFile(kept, before)
          const copy = copyDefinitions(s.config)
          writeFileSync(join(copy.dirs.schemaDir, 'languages.ts'), after)
          const { schemaDir, componentsDir } = copy.dirs
          const { set, problems } = loadSchemaDirectory(schemaDir, { componentsDir })
          copy.close()
          expect(problems).toEqual([])
          await db.transaction(async (tx) => {
            await tx.q.deleteFrom('language').where('iso_code', '=', 'da-DK').execute()
            await updateSchemaStateHash(tx, (await currentSchemaState(tx)).id, hashSchemaSet(set))
            await noteWork(tx, MAIN_FILES, {
              files: [{ key: 'schema/languages.ts', before, after }],
            })
          })
        })
      const crombolo = (...args: string[]) =>
        commandBeside([...args, '-o', 'json'], {
          cwd: s.root,
          env: {
            ...process.env,
            ...(s.config.sqliteFile ? { CROMBOLO_SQLITE_FILE: s.config.sqliteFile } : {}),
            CROMBOLO_SCHEMA_DIR: s.config.schemaDir,
            CROMBOLO_COMPONENTS_DIR: s.config.componentsDir,
            CROMBOLO_MEDIA_DIR: s.config.mediaDir,
          },
        })
      /** Work of another process that nothing stops, from its beginning to its end. */
      const elsewhere = async (method: string, path: string, body?: unknown) =>
        expect(await s.killed({ requests: [{ method, path, body }] })).toBe(false)
      const headline = async () => {
        const model = await s.h.json<{ properties: Array<{ alias: string }> }>(
          `${V1}/document-type/${type}`,
        )
        const properties = model.properties.map((p) =>
          p.alias === 'title' ? { ...p, alias: 'headline' } : p,
        )
        return { ...model, properties }
      }
      return { ...s, landed, crombolo, elsewhere, headline, type, text, seen, stopped, sync }
    }
    const DONE = {
      page: 'Welcome',
      field: 'headline',
      fieldInFile: 'headline',
      danish: false,
      danishInFile: false,
      noted: 0,
    }

    /** Danish deleted, and nothing else. */
    const GONE = { ...DONE, page: 'No heading', field: 'title', fieldInFile: 'title' }

    test('a sync writes them first, so nothing that was saved is taken back', async () => {
      const s = await site()
      await s.stopped('PUT', `${V1}/document-type/${s.type}`, await s.headline())
      const taken = await s.sync()
      expect(await s.started(s.seen)).toEqual({ ...DONE, danish: true, danishInFile: true })
      // On Postgres the server beside may have taken it up by then.
      if (dialectUnderTest === 'sqlite' || !beside)
        expect(missed > 0, 'No page is missed as story 1268 says: take the wait out').toBe(beside)
      missed = 0
      await s.stopped('DELETE', `${V1}/language/da-DK`)
      expect([taken.action, (await s.sync()).action]).toEqual(['applied', 'skipped-same'])
      expect(await s.started(s.seen)).toEqual(DONE)
      expect(missed).toBe(0)
    })

    for (const development of [true, false])
      test(`so does a start, for a change saved as it starts (${development ? 'development' : 'production'})`, async () => {
        const s = await site({ development })
        expect(
          await meanwhile(
            'start:work-finished',
            () => s.stopped('DELETE', `${V1}/language/da-DK`),
            () => s.started(s.seen),
          ),
        ).toEqual(GONE)
      })

    test('a change that lands as a sync is about to read them is not taken back', async () => {
      const s = await site()
      expect((await meanwhile('sync:to-read', s.landed, s.sync)).action).toBe('skipped-same')
      expect(await s.started(s.seen)).toEqual(GONE)
      expect(missed).toBe(0)
    })

    test('`crombolo types sync` leaves what was saved as it is', async () => {
      const s = await site()
      await s.stopped('DELETE', `${V1}/language/da-DK`)
      const ran = await s.crombolo('types', 'sync')
      expect(ran.code, `${ran.out}\n${ran.err}`).toBe(0)
      expect(JSON.parse(ran.out)).toMatchObject({ action: 'skipped-same', changed: false })
      expect(await s.started(s.seen)).toEqual(GONE)
      expect(missed).toBe(0)
    })

    test('nor is one that another process begins and ends while a sync is at work', async () => {
      const s = await site()
      const whole = async () => {
        await s.landed()
        await s.inDb(async (db) => {
          // Under a lock of its own: the sync holds `Schema`, which a process apart doesn't see on SQLite.
          const kind = { ...MAIN_FILES, lock: Locks.Servers }
          const hands = filesHands({ dirs: () => s.config })
          for (const { id } of await new UnfinishedWorkRepository(db).all())
            await finishWork(db, kind, hands, id)
        })
      }
      expect((await meanwhile('sync:read', whole, s.sync)).action).toBe('skipped-same')
      expect(await s.started(s.seen)).toEqual(GONE)
      expect(missed).toBe(0)
    })

    if (beside) {
      sqliteOnly(
        'so it is with a server that watches its files, and another beside it',
        async () => {
          const s = await site()
          await s.elsewhere('DELETE', `${V1}/language/da-DK`)
          const reports: string[] = []
          // The server beside watches them too, and either may read them first.
          const added = () => reads > 0 || s.text('schema/languages.ts').includes('da-DK')
          let reads = 0
          const over = atStopPoints(async (point) => {
            if (point === 'sync:read' && added() && ++reads === 1)
              await s.elsewhere('DELETE', `${V1}/language/da-DK`)
          })
          const node = { nodeId: 'watching', revision: s.config.schemaRevision }
          const watcher = watchSchema(
            s.h.server.db,
            s.config,
            node,
            (r) => void reports.push(r.action),
          )
          try {
            await s.elsewhere('POST', `${V1}/language`, danish)
            for (let n = 0; n < 300 && reports.length === 0; n++) await Bun.sleep(100)
            await Bun.sleep(500)
          } finally {
            watcher?.close()
            over()
          }
          expect([reads > 1, new Set(reports)]).toEqual([true, new Set(['skipped-same'])])
          expect(await s.started(s.seen)).toEqual(GONE)
        },
      )

      sqliteOnly('a save made while another process changes the files keeps both', async () => {
        const s = await site()
        const saved = await meanwhile(
          'definitions:copied',
          () => s.elsewhere('DELETE', `${V1}/language/da-DK`),
          () => s.h.post(`${V1}/language`, swedish),
        )
        expect(saved.status, await saved.clone().text()).toBeLessThan(300)
        expect(s.text('schema/languages.ts')).toContain('sv-SE')
        expect(await new LanguageRepository(s.h.server.db).byIso('sv-SE')).toBeDefined()
        expect((await s.sync()).action).toBe('skipped-same')
        expect(await s.started(s.seen)).toEqual(GONE)
        expect(missed).toBe(0)
      })
    }

    test('files that never stop changing refuse a save and a sync, and nothing is kept', async () => {
      const s = await site()
      const file = join(s.root, TYPE)
      const over = atStopPoints((point) => {
        if (point === 'definitions:copied' || point === 'sync:read') appendFileSync(file, '\n')
      })
      try {
        const saved = await s.h.post(`${V1}/language`, swedish)
        expect([saved.status, await saved.text()]).toEqual([
          409,
          expect.stringContaining('are being changed by someone or something else'),
        ])
        expect(await new LanguageRepository(s.h.server.db).byIso('sv-SE')).toBeUndefined()
        expect(s.text('schema/languages.ts')).not.toContain('sv-SE')
        writeFileSync(file, s.text(TYPE).replace("name: 'Title'", "name: 'Heading'"))
        expect(await s.sync()).toMatchObject({ action: 'refused', overtaken: true })
      } finally {
        over()
      }
      expect((await s.sync()).action).toBe('applied')
    })

    for (const args of [
      ['upgrade', '--backup-taken'],
      ['upgrade', 'check', '--fix', '--backup-taken'],
    ])
      test(`\`crombolo ${args.join(' ')}\` leaves what was saved as it is`, async () => {
        const s = await site()
        await s.stopped('DELETE', `${V1}/language/da-DK`)
        const ran = await s.crombolo(...args)
        expect(ran.code, `${ran.out}\n${ran.err}`).toBe(0)
        expect(await s.started(s.seen)).toEqual(GONE)
        expect(missed).toBe(0)
      })

    test('nor does either take in files that change while it reads them, and says so', async () => {
      const s = await site()
      const over = atStopPoints((point) => {
        if (point === 'sync:read') appendFileSync(join(s.root, TYPE), '// Mine\n')
      })
      const why = 'the site’s files were being changed while they were read'
      const mine = () =>
        writeFileSync(join(s.root, TYPE), s.text(TYPE).replace("name: 'Title'", "name: 'Heading'"))
      mine()
      try {
        await expect(upgradeFix(s.config, { backupTaken: true })).rejects.toThrow(
          `The schema was not applied: ${why}. Try again in a moment.`,
        )
        expect(await upgradeRun(s.config, { backupTaken: true })).toMatchObject({
          action: 'refused',
          reasons: [{ message: why }],
        })
      } finally {
        over()
      }
    })

    test('a start that can’t write them goes on with what the database has, and says so', async () => {
      const s = await site()
      await s.stopped('DELETE', `${V1}/language/da-DK`)
      const open = (dir: string) => {
        chmodSync(dir, statSync(dir).isDirectory() ? 0o777 : 0o666)
        if (statSync(dir).isDirectory()) for (const name of readdirSync(dir)) open(join(dir, name))
      }
      for (const dir of [s.root, s.folder]) open(dir)
      const schema = join(s.root, 'schema')
      chmodSync(schema, 0o555)
      const root = process.geteuid?.() === 0
      if (root) process.seteuid?.(65534)
      const waits = {
        page: 'No heading',
        field: 'title',
        fieldInFile: 'title',
        danish: false,
        danishInFile: true,
        noted: 1,
      }
      try {
        await s.started(async (h) => {
          expect(await s.seen(h)).toEqual(waits)
          const health = await h.server.fetch(new Request('http://localhost/health'))
          expect([health.status, (await health.json()).definitions]).toEqual([200, { waiting: 1 }])
          const [said = ''] = await cutShort(h.server.db, s.config)
          expect(said).toContain('schema/languages.ts')
          expect(said).toContain('The last try failed: ')
        })
        const refused = await s.sync()
        expect([refused.action, refused.reason]).toEqual([
          'refused',
          expect.stringContaining('schema/languages.ts'),
        ])
      } finally {
        if (root) process.seteuid?.(0)
        chmodSync(schema, 0o755)
      }
      const last = { ...waits, danishInFile: false, noted: 0 }
      expect(await s.started(s.seen)).toEqual(last)
      expect((await s.sync()).action).toBe('skipped-same')
    })
  })
