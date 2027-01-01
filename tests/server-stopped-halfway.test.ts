/**
 * Story 952: a server killed at each named point leaves a sound site. Each is a process of its own,
 * killed, and started again; with one server, and with a second that runs throughout.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { MEDIA_JOBS } from '@crombolo/content'
import { FILE_CONTENT_TYPE_KEY, type StopPoint } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  NodeRepository,
  TransferRunRepository,
  UnfinishedWorkRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  createDiagnosticsPort,
  extractTarball,
  fileSystemMediaStore,
  mediaStoreFor,
  removeUnnamedFileObjects,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { mediaMaker } from './support/media-commands.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { otherSite, shelved, siteOf } from './support/replaced-site.ts'
import { stoppable } from './support/stops.ts'
import { BULLETIN, bulletinLive } from './support/two-languages.ts'
import { undo, undone } from './support/undone.ts'

setDefaultTimeout(600_000)

/** What a site is asked once, however many servers of it are looked at. */
const once = <T>(ask: (h: Harness) => Promise<T>) => {
  let said: Promise<T> | undefined
  return (h: Harness) => (said ??= ask(h))
}

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

async function pages(h: Harness) {
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  return async (name: string, parent: string | null) => {
    const made = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      ...saved(name),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const live = await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    expect(live.status, await live.clone().text()).toBe(200)
    return key
  }
}

const asked = async (h: Harness, path: string) => {
  const answer = await h.server.fetch(
    new Request(`http://localhost${path}`, { redirect: 'manual' }),
  )
  return [answer.status, answer.headers.get('location')]
}

const filesUnder = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
        .filter((path) => !path.startsWith('.temp'))
        .toSorted()
    : []

for (const beside of [false, true])
  describe(`a server killed ${beside ? 'beside another' : 'by itself'} (${dialectUnderTest}, story 952)`, () => {
    test('a page renamed and published has its old address redirect, or is as it was', async () => {
      const s = await stoppable(cleanup, beside)
      const make = await pages(s.h)
      const home = await make('Home', null)
      const about = await make('About', home)
      const rename = (name: string, point: StopPoint) =>
        s.killed({
          point,
          requests: [
            {
              method: 'PUT',
              path: `${V1}/document/${about}/update-and-publish`,
              body: { ...saved(name), culturesToPublish: [null] },
            },
          ],
        })
      expect(await rename('Contact', 'content:written')).toBe(true)
      expect(
        await s.started(async (h) => [await asked(h, '/about'), await asked(h, '/contact')]),
      ).toEqual([
        [200, null],
        [404, null],
      ])
      expect(await rename('Contact', 'redirects:to-record')).toBe(true)
      expect(
        await s.started(async (h) => [await asked(h, '/about'), await asked(h, '/contact')]),
      ).toEqual([
        [301, '/contact'],
        [200, null],
      ])
    })

    test('a page moved, one renamed in a workspace, and the setting of addresses redirect too', async () => {
      const s = await stoppable(cleanup, beside)
      const make = await pages(s.h)
      const home = await make('Home', null)
      const about = await make('About', home)
      const team = await make('Team', home)
      expect(
        await s.killed({
          point: 'redirects:to-record',
          requests: [
            {
              method: 'PUT',
              path: `${V1}/document/${team}/move`,
              body: { target: { id: about } },
            },
          ],
        }),
      ).toBe(true)
      expect(await s.started((h) => asked(h, '/team'))).toEqual([301, '/about/team'])
      expect(
        await s.killed({
          point: 'redirects:to-record',
          requests: [
            {
              method: 'PUT',
              path: `${BACKOFFICE}/crombolo/api/url-options`,
              body: { hideTopLevel: false },
            },
          ],
        }),
      ).toBe(true)
      expect(await s.started((h) => asked(h, '/about'))).toEqual([301, '/home/about'])
    })

    test('a workspace is published whole, its old address redirecting, and undone whole', async () => {
      const s = await stoppable(cleanup, beside)
      const make = await pages(s.h)
      const about = await make('About', await make('Home', null))
      const opened = await s.h.post(WORKSPACES, { name: 'Rename' })
      expect(opened.status).toBe(201)
      const { key: workspace } = (await opened.json()) as { key: string }
      const edited = await s.h.call(`${V1}/document/${about}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
        body: JSON.stringify(saved('Contact')),
      })
      expect(edited.status, await edited.clone().text()).toBe(200)
      const both = async (h: Harness) => [await asked(h, '/about'), await asked(h, '/contact')]
      const publish = (point: StopPoint) =>
        s.killed({
          point,
          requests: [{ method: 'POST', path: `${WORKSPACES}/${workspace}/publish`, body: {} }],
        })
      const [there, moved, never] = [
        [200, null],
        [301, '/contact'],
        [404, null],
      ]
      expect(await publish('publish:all-written')).toBe(true)
      expect(await s.started(both)).toEqual([there, never])
      expect(await publish('redirects:to-record')).toBe(true)
      expect(await s.started(both)).toEqual([moved, there])

      const change = await s.started(async (h) => {
        const { items } = await h.json<{ items: Array<{ id: string }> }>(
          `${BACKOFFICE}/crombolo/api/changes`,
        )
        return items[0]?.id
      })
      const undoing = await s.started(once((h) => undo(h, change as string)))
      expect(await s.started(both)).toEqual([moved, there])
      const publishUndo = (point: StopPoint) =>
        s.killed({
          point,
          requests: [
            { method: 'POST', path: `${WORKSPACES}/${undoing.change?.key}/publish`, body: {} },
          ],
        })
      expect(await publishUndo('publish:all-written'), s.answered()).toBe(true)
      expect(await s.started(both)).toEqual([moved, there])
      expect(await publishUndo('redirects:to-record'), s.answered()).toBe(true)
      // The undo is published as any change is, so the address it takes away redirects too.
      expect(await s.started(both)).toEqual([there, [301, '/about']])
    })

    test('an upload is an item with its file, or neither', async () => {
      const s = await stoppable(cleanup, beside)
      const id = crypto.randomUUID()
      const form = new FormData()
      form.set('Id', id)
      form.set('File', new File(['%PDF-1.7'], 'menu.pdf'))
      expect((await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(
        201,
      )
      const type = await s.inDb((db) =>
        new ContentTypeRepository(db, { kind: 'media' }).byAlias('File'),
      )
      const key = crypto.randomUUID()
      const create = {
        method: 'POST',
        path: `${V1}/media`,
        body: {
          id: key,
          mediaType: { id: type?.key },
          parent: null,
          values: [
            { alias: 'umbracoFile', culture: null, segment: null, value: { temporaryFileId: id } },
          ],
          variants: [{ culture: null, segment: null, name: 'Menu' }],
        },
      }
      expect(await s.killed({ point: 'media:placed', requests: [create] })).toBe(true)
      expect(filesUnder(s.config.mediaDir)).toHaveLength(1)
      const item = async (h: Harness) => (await h.call(`${V1}/media/${key}`)).status
      expect(await s.started(item)).toBe(404)
      expect(filesUnder(s.config.mediaDir)).toEqual([])
      // The upload is still there to be saved with.
      expect(await s.killed({ point: 'job:taken', requests: [create] })).toBe(false)
      expect(await s.started(item)).toBe(200)
      expect(filesUnder(s.config.mediaDir)).toHaveLength(1)
    })

    test('a page’s file is the page’s, or goes with the clean-up of what nothing names', async () => {
      const s = await stoppable(cleanup, beside)
      const id = crypto.randomUUID()
      const form = new FormData()
      form.set('Id', id)
      form.set('File', new File(['%PDF-1.7'], 'menu.pdf'))
      expect((await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(
        201,
      )
      const key = crypto.randomUUID()
      const create = {
        method: 'POST',
        path: `${V1}/document`,
        body: {
          id: key,
          documentType: { id: FILE_CONTENT_TYPE_KEY },
          template: null,
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: { temporaryFileId: id } }],
          variants: [{ culture: null, segment: null, name: 'menu.pdf' }],
        },
      }
      const files = join(s.config.mediaDir, 'files')
      const store = fileSystemMediaStore(s.config.mediaDir)
      const tidied = (at: Date) => s.inDb((db) => removeUnnamedFileObjects(db, store, at))
      expect(await s.killed({ point: 'media:file-placed', requests: [create] })).toBe(true)
      expect(filesUnder(files)).toHaveLength(1)
      const item = async (h: Harness) => (await h.call(`${V1}/document/${key}`)).status
      expect(await s.started(item)).toBe(404)
      expect(await tidied(new Date())).toBe(0)
      expect(await tidied(new Date(Date.now() + 61 * 60_000))).toBe(1)
      expect(existsSync(files) ? filesUnder(files) : []).toEqual([])
      expect(await s.killed({ point: 'job:taken', requests: [create] })).toBe(false)
      expect(await s.started(item)).toBe(200)
      expect(filesUnder(files)).toHaveLength(1)
    })

    test('media deleted, and the bin emptied, leave no file served, and an undo has it', async () => {
      const s = await stoppable(cleanup, beside)
      const make = mediaMaker(s.h)
      const [one, two] = [await make.image('One'), await make.image('Two')]
      expect(filesUnder(s.config.mediaDir).length).toBeGreaterThanOrEqual(2)
      const gone = async (h: Harness, item: { key: string; src: string }) => [
        (await h.call(`${V1}/media/${item.key}`)).status,
        existsSync(join(s.config.mediaDir, item.src.replace('/media/', ''))),
      ]
      expect(
        await s.killed({
          point: 'media:files-to-delete',
          nth: 2,
          requests: [{ method: 'DELETE', path: `${V1}/media/${one.key}` }],
        }),
      ).toBe(true)
      expect(await s.started((h) => gone(h, one))).toEqual([404, false])
      // Finished by the start, it is kept for the undo, not deleted (story 943).
      expect(filesUnder(join(s.config.mediaDir, '.deleted'))).toHaveLength(1)
      expect(
        await s.started(async (h) => {
          const changes = `${BACKOFFICE}/crombolo/api/changes`
          const { items } = await h.json<{ items: Array<{ id: string }> }>(changes)
          if ((await gone(h, one))[0] === 404) await undone(h, items[0]?.id as string)
          return gone(h, one)
        }),
      ).toEqual([200, true])
      const binned = once((h) => h.put(`${V1}/media/${two.key}/move-to-recycle-bin`, {}))
      expect(await s.started(async (h) => (await binned(h)).status)).toBe(200)
      expect(
        await s.killed({
          point: 'media:files-to-delete',
          requests: [{ method: 'DELETE', path: `${V1}/recycle-bin/media` }],
        }),
      ).toBe(true)
      expect(await s.started((h) => gone(h, two))).toEqual([404, false])
    })

    test('each background job on media is done once, wherever it stops', async () => {
      const s = await stoppable(cleanup, beside)
      const make = mediaMaker(s.h)
      const into = await make.folder('Into')
      const items: Record<string, string> = {}
      const stops = ['job:taken', 'job:done'] as const
      const names = Object.values(MEDIA_JOBS)
      const setUp: Array<{ method: string; path: string }> = []
      for (const name of names)
        for (const point of stops) {
          const { key } = await make.image(`${name} ${point}`)
          items[`${name} ${point}`] = key
          if (name === MEDIA_JOBS.restore)
            setUp.push({ method: 'PUT', path: `${V1}/media/${key}/move-to-recycle-bin` })
        }
      for (const { method, path } of setUp)
        expect((await s.h.call(path, { method })).status).toBe(200)
      // The one beside looks for jobs too, and one it takes first is never stopped.
      await s.h.server.backgroundJobs.stop()
      const by = { name: 'test' }
      const payload = (name: string, key: string): unknown =>
        ({
          [MEDIA_JOBS.trash]: { keys: [key], by },
          [MEDIA_JOBS.restore]: { key, targetKey: null, by },
          [MEDIA_JOBS.move]: { keys: [key], targetKey: into, by },
          [MEDIA_JOBS.delete]: { key, fromBin: false, by },
          [MEDIA_JOBS.emptyBin]: { by },
        })[name]
      // The job of a server that stopped is taken up once it has been silent for two minutes.
      const takenUp = async (db: Db, h: Harness) => {
        await db.q
          .updateTable('job')
          .set({ claimed_at: new Date(0).toISOString().replace('T', ' ').slice(0, 19) as never })
          .where('state', '=', 'running')
          .execute()
        await h.server.backgroundJobs.runDue()
        const left = await db.q.selectFrom('job').select(['name', 'state', 'last_error']).execute()
        return left.filter(({ state }) => state !== 'succeeded')
      }
      const after: Record<string, unknown> = {
        [MEDIA_JOBS.trash]: [true, -21],
        [MEDIA_JOBS.restore]: [false, -1],
        [MEDIA_JOBS.move]: [false, 'into'],
        [MEDIA_JOBS.delete]: undefined,
        [MEDIA_JOBS.emptyBin]: undefined,
      }
      for (const name of names)
        for (const point of stops) {
          const key = items[`${name} ${point}`] as string
          expect(
            await s.killed({ point, job: { name, payload: payload(name, key) } }),
            `${name} ${point}`,
          ).toBe(true)
          const seen = await s.started(async (h) => {
            const { db } = h.server
            const left = await takenUp(db, h)
            const nodes = new NodeRepository(db)
            const node = name === MEDIA_JOBS.emptyBin ? undefined : await nodes.byKey(key)
            const parent = node && (await nodes.byId(node.parentId))
            return {
              left,
              node: node && [node.trashed, parent?.key === into ? 'into' : node.parentId],
            }
          })
          expect(seen, `${name} ${point}`).toEqual({ left: [], node: after[name] as never })
        }
    })

    for (const replace of [false, true])
      test(`${replace ? 'a replace' : 'an import'} is finished, or taken back whole`, async () => {
        const { file, key } = await otherSite(cleanup, '1.0.0', 'harbour.txt')
        const s = await stoppable(cleanup, beside, BULLETIN, {
          trustedKeys: [{ name: 'Other', publicKey: key }],
        })
        await bulletinLive(s.h.server.db, s.h.server.config, false)
        await shelved(s.h.server.db)
        const bundle = join(s.folder, 'unpacked')
        mkdirSync(bundle)
        await extractTarball(file, bundle)
        const look = async () => ({
          ...(await siteOf({ dir: s.root, inDb: s.inDb })),
          media: filesUnder(s.config.mediaDir),
        })
        const before = await look()
        const install = {
          bundle,
          installTemplates: true,
          backupTaken: true,
          firstContent: true,
          ...(replace ? { replace: 'replace' as const } : { allowNewer: true, publish: true }),
        }
        const runs = () =>
          s.inDb(async (db) => (await new TransferRunRepository(db).recent(50)).length)
        const pending = () => {
          const at = join(s.root, '.crombolo', 'transfer')
          return existsSync(at) ? readdirSync(at).filter((name) => name.startsWith('pending-')) : []
        }
        const none = await runs()
        expect(await s.killed({ point: 'import:staged', install })).toBe(true)
        expect(filesUnder(s.config.mediaDir)).toHaveLength(1)
        await s.started(async () => null)
        expect(await look()).toEqual(before)
        expect([await runs(), pending()]).toEqual([none, []])

        expect(await s.killed({ point: 'import:committed', install })).toBe(true)
        await s.started(async () => null)
        const after = await look()
        expect(after.types).toContain('article')
        expect(after.files).toContain('components/content-types/article.type.ts')
        expect(after.typeless).toEqual([])
        expect(after.media).toHaveLength(1)
        expect([await runs(), pending()]).toEqual([none + 1, []])
      })
  })

describe(`an import stopped after its content is in (${dialectUnderTest}, story 952)`, () => {
  const ready = async (other: Awaited<ReturnType<typeof otherSite>>) => {
    const s = await stoppable(cleanup, false, BULLETIN, {
      trustedKeys: [{ name: 'Other', publicKey: other.key }],
    })
    await bulletinLive(s.h.server.db, s.h.server.config, false)
    await shelved(s.h.server.db)
    const bundle = join(s.folder, 'unpacked')
    mkdirSync(bundle)
    await extractTarball(other.file, bundle)
    const install = {
      bundle,
      installTemplates: true,
      backupTaken: true,
      replace: 'replace' as const,
    }
    return { ...s, install }
  }
  /** What `crombolo health` says of it, whether or not the site starts. */
  const unfinished = (s: Awaited<ReturnType<typeof stoppable>>) =>
    s.inDb(async (db) => {
      const port = createDiagnosticsPort({
        config: s.config,
        db,
        media: await mediaStoreFor(s.config),
      })
      const { checks } = port.groups().find(({ name }) => name === 'Database') ?? { checks: [] }
      const id = checks.find(({ name }) => name === 'Work cut short')?.id
      const found = (await port.run('Database'))?.find((check) => check.id === id)
      return found?.results?.map(({ message }) => message) ?? []
    })

  test('at each step after it, it is finished as one that was never stopped', async () => {
    const other = await otherSite(cleanup, '1.0.0', 'harbour.txt')
    const left: unknown[] = []
    for (let nth = 1, stopped = true; stopped; nth++) {
      expect(nth).toBeLessThan(40)
      const s = await ready(other)
      stopped = await s.killed({ point: 'import:step', nth, install: s.install })
      left.push(
        await s.started(async () => ({
          ...(await siteOf({ dir: s.root, inDb: s.inDb })),
          media: filesUnder(s.config.mediaDir).length,
          said: await unfinished(s),
        })),
      )
    }
    expect(left.length).toBeGreaterThan(3)
    const whole = left.at(-1)
    for (const each of left) expect(each).toEqual(whole)
  })

  test('one whose folder is on another server is named, with what to do, until it is back', async () => {
    const s = await ready(await otherSite(cleanup))
    expect(await s.killed({ point: 'import:committed', install: s.install })).toBe(true)
    const [there, away] = [join(s.root, '.crombolo', 'transfer'), join(s.folder, 'away')]
    renameSync(there, away)
    expect((await unfinished(s)).join()).toMatch(
      /was cut short.*Start the server that has the folder \.crombolo\/transfer\//,
    )
    rmSync(there, { recursive: true, force: true })
    renameSync(away, there)
    await s.started(async () => null)
    expect(await unfinished(s)).toEqual(['Nothing was stopped partway.'])
  })
})

/** The definitions, languages and settings of Main that a change writes in rows and in files. */
for (const beside of [false, true])
  describe(`a definition changed as a server is killed (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1097)`, () => {
    const TYPES = 'components/content-types'
    const memberType = (alias: string) => ({
      alias,
      name: `A ${alias}`,
      icon: 'icon-user',
      allowedAsRoot: false,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      collection: null,
      properties: [],
      containers: [],
      compositions: [],
    })
    const site = async () => {
      const s = await stoppable(cleanup, beside, {}, { schemaWritable: true })
      const text = (path: string) => {
        const file = join(s.root, path)
        return existsSync(file) ? readFileSync(file, 'utf8') : undefined
      }
      /** What the database and the files each have of a type, and the version they make. */
      const typed = (alias: string, file: string, kind: 'document' | 'member' = 'document') => {
        return async (h: Harness) => ({
          row:
            (await new ContentTypeRepository(h.server.db, { kind }).byAlias(alias)) !== undefined,
          file: text(file) !== undefined,
          noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
        })
      }
      return { ...s, text, typed }
    }
    const [none, whole] = [
      { row: false, file: false, noted: 0 },
      { row: true, file: true, noted: 0 },
    ]

    test('one made is there with its file and its version, or neither is', async () => {
      const s = await site()
      const version = s.text('schema/schema.ts')
      const make = (alias: string, point: StopPoint) =>
        s.killed({
          point,
          requests: [{ method: 'POST', path: `${V1}/member-type`, body: memberType(alias) }],
        })
      const look = (alias: string) =>
        s.typed(alias, `schema/member-types/${alias}.type.ts`, 'member')
      expect(await make('visitor', 'definitions:written'), s.answered()).toBe(true)
      expect(await s.started(look('visitor'))).toEqual(none)
      expect(s.text('schema/schema.ts')).toBe(version as string)
      for (const [alias, point] of [
        ['patron', 'definitions:committed'],
        ['donor', 'definitions:file'],
      ] as const) {
        const was = s.text('schema/schema.ts')
        expect(await make(alias, point), s.answered()).toBe(true)
        expect(await s.started(look(alias))).toEqual(whole)
        expect(s.text('schema/schema.ts')).not.toBe(was as string)
      }
    })

    test('one moved to a folder takes its template, or stays with it', async () => {
      const s = await site()
      const move = (folder: string, point: StopPoint) =>
        s.killed({
          point,
          requests: [
            {
              method: 'POST',
              path: `${BACKOFFICE}/crombolo/api/types/tree-move`,
              body: { alias: 'contentPage', folder },
            },
          ],
        })
      const at = (folder: string) =>
        ['type.ts', 'tsx'].map(
          (end) => s.text(`${TYPES}/${folder}contentPage.${end}`) !== undefined,
        )
      expect(await move('Shop', 'definitions:written'), s.answered()).toBe(true)
      await s.started(async () => {})
      expect([at(''), at('Shop/')]).toEqual([
        [true, true],
        [false, false],
      ])
      expect(await move('Shop', 'definitions:file'), s.answered()).toBe(true)
      expect(await s.started(s.typed('contentPage', `${TYPES}/Shop/contentPage.type.ts`))).toEqual(
        whole,
      )
      expect([at(''), at('Shop/')]).toEqual([
        [false, false],
        [true, true],
      ])
    })

    test('a language and the address setting are in their files too', async () => {
      const s = await site()
      const stopped = async (method: string, path: string, body?: unknown) => {
        expect(
          await s.killed({ point: 'definitions:committed', requests: [{ method, path, body }] }),
          s.answered(),
        ).toBe(true)
        return s.started(
          async (h) => (await new UnfinishedWorkRepository(h.server.db).all()).length,
        )
      }
      const danish = { isDefault: false, isMandatory: false, fallbackIsoCode: null }
      expect(
        await stopped('POST', `${V1}/language`, { ...danish, isoCode: 'da-DK', name: 'Danish' }),
      ).toBe(0)
      expect(s.text('schema/languages.ts')).toContain('da-DK')
      expect(await stopped('DELETE', `${V1}/language/da-DK`)).toBe(0)
      expect(s.text('schema/languages.ts')).not.toContain('da-DK')
      expect(
        await stopped('PUT', `${BACKOFFICE}/crombolo/api/url-options`, { hideTopLevel: false }),
      ).toBe(0)
      expect(s.text('schema/schema.ts')).toContain('hideTopLevel: false')
    })

    test('what follows a publish is done after the server that published has stopped', async () => {
      const s = await site()
      const open = async (name: string, text: string) => {
        const { key } = (await (await s.h.post(WORKSPACES, { name })).json()) as { key: string }
        const saved = await s.h.call(`${V1}/partial-view`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
          body: JSON.stringify({ name: 'heading.tsx', parent: null, content: text }),
        })
        expect(saved.status, await saved.clone().text()).toBe(201)
        return key
      }
      const [first, second] = [
        await open('First', 'export const Heading = () => <h1>First</h1>\n'),
        await open('Second', 'export const Heading = () => <h2>Second</h2>\n'),
      ]
      // Story 1220: with one of the site's own code beside it.
      const carried = await s.h.call(`${WORKSPACES}/${first}/site-files`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: 'routes/hello.ts', text: 'export default {}\n' }),
      })
      expect(carried.status, await carried.clone().text()).toBe(200)
      const after = async (h: Harness) => ({
        raised: await h.server.db.q
          .selectFrom('workspace_conflict_raised')
          .innerJoin('workspace', 'workspace.id', 'workspace_conflict_raised.workspace_id')
          .select('workspace.key')
          .execute(),
        noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
      })
      expect(
        await s.killed({
          point: 'publish:to-place',
          requests: [{ method: 'POST', path: `${WORKSPACES}/${first}/publish`, body: {} }],
        }),
        s.answered(),
      ).toBe(true)
      const seen = await s.started(after)
      expect(seen.raised.map(({ key }) => String(key).toLowerCase())).toEqual([second])
      expect(seen.noted).toBe(0)
      expect(s.text('routes/hello.ts')).toBe('export default {}\n')
    })
  })

/** What a publish writes in the site's folder, which its server is killed in the middle of. */
for (const beside of [false, true])
  describe(`the files of a publish as its server is killed (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1098)`, () => {
    const HEADING = 'components/parts/heading.tsx'
    const NEW = 'css/new/print.css'
    const OLD = 'css/old/screen.css'
    const TYPE = 'components/content-types/contentPage.type.ts'
    const heading = (word: string) => `export const Heading = () => <h1>${word}</h1>\n`
    const site = async () => {
      const s = await stoppable(
        cleanup,
        beside,
        { [HEADING]: heading('Welcome'), [OLD]: 'p { color: red; }' },
        { schemaWritable: true },
      )
      const at = (root: string) => {
        const text = (path: string) =>
          existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : ''
        return {
          heading: text(HEADING),
          added: text(NEW) !== '',
          old: text(OLD) !== '',
          type: text(TYPE).includes('extra'),
          folder: existsSync(join(root, 'css/new')),
        }
      }
      /** In the site's own folders: a server's copy of its views is left an hour for others (1339). */
      const prepared = (root: string) =>
        filesUnder(root).filter((path) => /\.(new|gone)$/.test(path) && !/^\.crombolo\//.test(path))
      const open = async (name: string, files: Record<string, string | null>) => {
        const { key } = (await (await s.h.post(WORKSPACES, { name })).json()) as { key: string }
        const id = (await new WorkspaceRepository(s.h.server.db).byKey(key))?.id as number
        for (const [path, text] of Object.entries(files))
          await new WorkspaceFileRepository(s.h.server.db).write(id, path, text, 'none')
        return key
      }
      /** The page type given a property in a workspace. */
      const typed = async (workspace: string) => {
        const key = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
        const model = await s.h.json<{ properties: Array<Record<string, unknown>> }>(
          `${V1}/document-type/${key}`,
        )
        const extra = { id: crypto.randomUUID(), alias: 'extra', name: 'Extra', sortOrder: 9 }
        const saved = await s.h.call(`${V1}/document-type/${key}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
          body: JSON.stringify({
            ...model,
            properties: [...model.properties, { ...model.properties[0], ...extra }],
          }),
        })
        expect(saved.status, await saved.clone().text()).toBe(200)
      }
      const publish = (workspace: string, point: StopPoint, nth = 1) =>
        s.killed({
          point,
          nth,
          requests: [
            {
              method: 'POST',
              path: `${WORKSPACES}/${workspace}/publish`,
              body: { accept: ['file-removed'] },
            },
          ],
        })
      const newest = () =>
        s.started(async (h) => {
          const { items } = await h.json<{ items: Array<{ id: string; kind: string }> }>(
            `${BACKOFFICE}/crombolo/api/changes`,
          )
          return items[0] as { id: string; kind: string }
        })
      /** The undo of a change, which waits to be published. */
      const undoing = async (change: string) =>
        (await s.started(once((h) => undo(h, change)))).change?.key as string
      /** What a server started after it finds: the files, and what is left of the stopped one. */
      const after = async () => ({
        ...(await s.started(async (h) => ({
          extra: (
            await new ContentTypeRepository(h.server.db).byAlias('contentPage')
          )?.properties.some((p) => p.alias === 'extra'),
          noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
        }))),
        ...at(s.root),
        prepared: prepared(s.root),
      })
      const all = {
        [HEADING]: heading('Sale'),
        'stylesheets/new/print.css': 'p { color: blue; }',
        'stylesheets/old/screen.css': null,
      }
      return { ...s, at, prepared, open, typed, publish, newest, undoing, after, all }
    }
    const left = { noted: 0, prepared: [] as string[] }
    const WAS = {
      heading: heading('Welcome'),
      added: false,
      old: true,
      type: false,
      folder: false,
    }
    const IS = { heading: heading('Sale'), added: true, old: false, type: true, folder: true }

    test('before its commit nothing of it is left; after, all its files are in place', async () => {
      const s = await site()
      const sale = await s.open('Sale', s.all)
      await s.typed(sale)
      expect(await s.publish(sale, 'publish:all-written'), s.answered()).toBe(true)
      expect({ ...s.at(s.root), folder: false }).toEqual(WAS)
      expect(s.prepared(s.root).length).toBeGreaterThan(0)
      expect(await s.after()).toEqual({ ...WAS, ...left, extra: false })
      expect(await s.publish(sale, 'publish:to-place'), s.answered()).toBe(true)
      expect({ ...s.at(s.root), folder: false }).toEqual(WAS)
      expect(await s.after()).toEqual({ ...IS, ...left, extra: true })
      expect((await s.newest()).kind).toBe('published-workspace')
    })

    test('so it is with one of its files in place, and with its undo', async () => {
      const s = await site()
      const sale = await s.open('Sale', s.all)
      await s.typed(sale)
      expect(await s.publish(sale, 'publish:file-renamed', 2), s.answered()).toBe(true)
      expect(await s.after()).toEqual({ ...IS, ...left, extra: true })
      const change = (await s.newest()).id
      const undoing = await s.undoing(change)
      expect(await s.after()).toEqual({ ...IS, ...left, extra: true })
      expect(await s.publish(undoing, 'publish:all-written'), s.answered()).toBe(true)
      expect(await s.after()).toEqual({ ...IS, ...left, extra: true })
      expect(await s.publish(undoing, 'publish:file-renamed'), s.answered()).toBe(true)
      expect({ ...(await s.after()), folder: false }).toEqual({ ...WAS, ...left, extra: false })
      expect((await s.newest()).kind).toBe('published-workspace')
    })

    test('several published together are all in place, the last of them on top', async () => {
      const s = await site()
      const [one, two] = [
        await s.open('One', { [HEADING]: heading('One'), 'stylesheets/new/print.css': 'a {}' }),
        await s.open('Two', { 'stylesheets/old/screen.css': null }),
      ]
      await s.typed(two)
      const made = await s.h.post(`${BACKOFFICE}/crombolo/api/releases`, {
        name: 'Both',
        workspaces: [one, two],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      const { key } = (await made.json()) as { key: string }
      const publish = (point: StopPoint, nth = 1) =>
        s.killed({
          point,
          nth,
          requests: [
            {
              method: 'POST',
              path: `${BACKOFFICE}/crombolo/api/releases/${key}/publish`,
              body: { accept: ['file-removed'] },
            },
          ],
        })
      expect(await publish('publish:all-written'), s.answered()).toBe(true)
      expect(await s.after()).toEqual({ ...WAS, ...left, extra: false })
      expect(await publish('publish:file-renamed'), s.answered()).toBe(true)
      expect(await s.after()).toEqual({ ...IS, ...left, heading: heading('One'), extra: true })
    })

    test('one undone beside it before it is started again stays undone', async () => {
      const s = await site()
      const sale = await s.open('Sale', s.all)
      expect(await s.publish(sale, 'publish:to-place'), s.answered()).toBe(true)
      const change = (await s.newest()).id
      const undoing = await s.undoing(change)
      expect(await s.publish(undoing, 'publish:to-place'), s.answered()).toBe(true)
      expect({ ...(await s.after()), folder: false }).toEqual({ ...WAS, ...left, extra: false })
    })

    test('a server whose publish another finished in its own folder has the files too', async () => {
      const s = await site()
      const elsewhere = join(s.folder, 'elsewhere')
      cpSync(s.root, elsewhere, { recursive: true })
      rmSync(join(elsewhere, '.crombolo'), { recursive: true, force: true })
      const sale = await s.open('Sale', s.all)
      await s.typed(sale)
      expect(await s.publish(sale, 'publish:to-place'), s.answered()).toBe(true)
      const there = JSON.parse(
        JSON.stringify({ ...s.config, nodeId: 'elsewhere' }).replaceAll(
          JSON.stringify(s.root).slice(1, -1),
          JSON.stringify(elsewhere).slice(1, -1),
        ),
      )
      const h = await signedInServer({ keepDatabase: true, config: there })
      expect(await new UnfinishedWorkRepository(h.server.db).all()).toEqual([])
      await h.db.close()
      expect(s.at(elsewhere)).toEqual(IS)
      // One running beside it may have brought the type by itself.
      expect({ ...s.at(s.root), folder: false, type: false }).toEqual(WAS)
      if (beside) {
        await s.h.server.poll()
        const opened = await s.h.post(WORKSPACES, { name: 'Next' })
        expect(opened.status, await opened.clone().text()).toBe(201)
        expect(s.at(s.root)).toMatchObject({ heading: IS.heading, added: true, old: false })
      }
      expect(await s.after()).toEqual({ ...IS, ...left, extra: true })
      expect((await s.newest()).kind).toBe('published-workspace')
    })

    test('a type’s search fields are in the type, its file and what search engines are told, or in none', async () => {
      const s = await site()
      const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
      const made = await s.h.post(`${V1}/document`, {
        documentType: { id: type },
        parent: null,
        ...saved('Words'),
      })
      expect(made.status, await made.clone().text()).toBe(201)
      const page = made.headers.get('umb-generated-resource') as string
      const live = await s.h.put(`${V1}/document/${page}/publish`, { publishSchedules: [] })
      expect(live.status, await live.clone().text()).toBe(200)
      const workspace = await s.open('Search', {})
      const given = await s.h.call(`${BACKOFFICE}/crombolo/api/seo/type`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
        body: JSON.stringify({ contentType: 'contentPage', seo: { description: '{title}' } }),
      })
      expect(given.status, await given.clone().text()).toBe(200)
      const found = async () => ({
        ...(await s.started(async (h) => ({
          type: (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.seo ?? null,
          told:
            (
              await h.json<{ meta: { description: { value?: string } } }>(
                `${BACKOFFICE}/crombolo/api/seo/preview?document=${page}`,
              )
            ).meta.description.value ?? null,
          noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
        }))),
        file: /seo: \{[^\n]*description: '\{title\}'/.test(
          readFileSync(join(s.root, TYPE), 'utf8'),
        ),
        prepared: s.prepared(s.root),
      })
      const none = { type: null, told: null, file: false, ...left }
      const all = { type: { description: '{title}' }, told: 'Words', file: true, ...left }
      expect(await s.publish(workspace, 'publish:all-written'), s.answered()).toBe(true)
      expect(await found()).toEqual(none)
      expect(await s.publish(workspace, 'publish:to-place'), s.answered()).toBe(true)
      // The server beside it reads the types' search fields again after ten seconds.
      if (beside) await Bun.sleep(10_000)
      expect(await found()).toEqual(all)
    })
  })
