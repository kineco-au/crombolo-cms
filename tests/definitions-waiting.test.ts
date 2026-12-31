/** Files that wait for a change of Main already saved: no sync reads them, and a start goes on without them (story 1097). */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  currentSchemaState,
  LanguageRepository,
  UnfinishedWorkRepository,
  updateSchemaStateHash,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { writeLanguagesFile } from '../packages/server/src/adapters/workspace-languages.ts'
import { cutShort } from '../packages/server/src/cut-short.ts'
import { copyDefinitions } from '../packages/server/src/definition-copy.ts'
import { noteWork } from '../packages/server/src/journal.ts'
import { MAIN_FILES } from '../packages/server/src/main-files.ts'
import { syncSchemaDirectory } from '../packages/server/src/schema.ts'
import { command } from './support/command.ts'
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

const TYPE = 'components/content-types/contentPage.type.ts'
const danish = {
  isoCode: 'da-DK',
  name: 'Danish',
  isDefault: false,
  isMandatory: false,
  fallbackIsoCode: null,
}

/** The page a visitor gets; a server beside may answer 404 for a moment after a sync of types. */
const visited = async (h: Harness) => {
  const ask = () => h.server.fetch(new Request('http://localhost/'))
  let answer = await ask()
  for (let n = 0; n < 50 && answer.status === 404; n++) {
    await Bun.sleep(100)
    answer = await ask()
  }
  const page = await answer.text()
  return /<main>(.*?)<\/main>/.exec(page)?.[1] ?? `${answer.status} ${page.slice(0, 600)}`
}

for (const beside of [false, true])
  describe(`files that wait (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1097)`, () => {
    const site = async (config: Partial<CromboloConfig> = {}) => {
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
      return { ...s, landed, type, text, seen, stopped, sync }
    }
    const DONE = {
      page: 'Welcome',
      field: 'headline',
      fieldInFile: 'headline',
      danish: false,
      danishInFile: false,
      noted: 0,
    }

    test('a sync writes them first, so nothing that was saved is taken back', async () => {
      const s = await site()
      const model = await s.h.json<{ properties: Array<{ alias: string }> }>(
        `${V1}/document-type/${s.type}`,
      )
      const renamed = model.properties.map((p) =>
        p.alias === 'title' ? { ...p, alias: 'headline' } : p,
      )
      await s.stopped('PUT', `${V1}/document-type/${s.type}`, { ...model, properties: renamed })
      const taken = await s.sync()
      expect(await s.started(s.seen)).toEqual({ ...DONE, danish: true, danishInFile: true })
      await s.stopped('DELETE', `${V1}/language/da-DK`)
      expect([taken.action, (await s.sync()).action]).toEqual(['applied', 'skipped-same'])
      expect(await s.started(s.seen)).toEqual(DONE)
    })

    for (const development of [true, false])
      test(`so does a start, for a change saved as it starts (${development ? 'development' : 'production'})`, async () => {
        const s = await site({ development })
        const gone = { ...DONE, page: 'No heading', field: 'title', fieldInFile: 'title' }
        expect(
          await meanwhile(
            'start:work-finished',
            () => s.stopped('DELETE', `${V1}/language/da-DK`),
            () => s.started(s.seen),
          ),
        ).toEqual(gone)
      })

    test('a change that lands as a sync is about to read them is not taken back', async () => {
      const s = await site()
      expect((await meanwhile('sync:to-read', s.landed, s.sync)).action).toBe('skipped-same')
      const gone = { ...DONE, page: 'No heading', field: 'title', fieldInFile: 'title' }
      expect(await s.started(s.seen)).toEqual(gone)
    })

    test('`crombolo types sync` leaves what was saved as it is', async () => {
      const s = await site()
      await s.stopped('DELETE', `${V1}/language/da-DK`)
      const ran = command(['types', 'sync', '-o', 'json'], {
        cwd: s.root,
        env: {
          ...process.env,
          ...(s.config.sqliteFile ? { CROMBOLO_SQLITE_FILE: s.config.sqliteFile } : {}),
          CROMBOLO_SCHEMA_DIR: s.config.schemaDir,
          CROMBOLO_COMPONENTS_DIR: s.config.componentsDir,
          CROMBOLO_MEDIA_DIR: s.config.mediaDir,
        },
      })
      expect(ran.code, `${ran.out}\n${ran.err}`).toBe(0)
      expect(JSON.parse(ran.out)).toMatchObject({ action: 'skipped-same', changed: false })
      const gone = { ...DONE, page: 'No heading', field: 'title', fieldInFile: 'title' }
      expect(await s.started(s.seen)).toEqual(gone)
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
