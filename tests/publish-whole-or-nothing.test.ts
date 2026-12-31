/**
 * Story 1000: a publish or an undo that fails leaves every file as it was, one that was made is
 * answered as made whatever fails after it, and what couldn't be done then is done later.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  RedirectRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  reconcileSiteFiles,
  type SchemaStore,
  schemaStoreOver,
  siteFileSourceFor,
} from '@crombolo/server'
import { FileMergeRefused } from '../packages/server/src/file-merge-refused.ts'
import { fileSystemMediaStore } from '../packages/server/src/media-store.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { meanwhile } from './support/stopped-at.ts'
import { undo, undone } from './support/undone.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const API = `${BACKOFFICE}/crombolo/api`
const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const heading = (word: string) => `export default () => <h1>${word}</h1>\n`

/** A schema store that can be put out of reach. */
function storeAt(dir: string) {
  const real = schemaStoreOver(fileSystemMediaStore(dir))
  const state = { down: false }
  const store: SchemaStore = {
    description: 'a store',
    list: async () => reach(() => real.list()),
    read: async (key) => reach(() => real.read(key)),
    write: async (key, text) => reach(() => real.write(key, text)),
    remove: async (key) => reach(() => real.remove(key)),
  }
  function reach<T>(work: () => T): T {
    if (state.down) throw new Error('The store can’t be reached')
    return work()
  }
  return { store, state, real }
}

async function site(options: { store?: boolean; files?: Record<string, string> } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'publish-whole-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'remote/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/parts/heading.tsx': heading('Welcome'),
    ...options.files,
  })
  const held = options.store ? storeAt(join(root, 'remote')) : undefined
  const server = async (keepDatabase = false) => {
    const h = await signedInServer({
      eachPublished: true,
      ...(keepDatabase ? { keepDatabase } : {}),
      config: {
        sqliteFile: join(root, 'site.sqlite'),
        siteDir: root,
        schemaDir: join(root, 'schema'),
        schemaCacheDir: join(root, 'cache'),
        ...(held ? { schemaStore: held.store } : {}),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.cache', 'components'),
        stylesheetsDir: join(root, 'css'),
        scriptsDir: join(root, 'scripts'),
        mediaDir: join(root, 'media'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    open.push(h)
    return h
  }
  const h = await server()
  const send = (method: string, path: string, body?: unknown, workspace?: string, by = h) =>
    by.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const opened = async (name: string) =>
    (
      (await (await ok(await send('POST', `${API}/workspaces`, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const save = async (path: string, text: string, workspace: string) =>
    ok(
      await send(
        'PUT',
        `${V1}/partial-view/${encodeURIComponent(path)}`,
        { content: text },
        workspace,
      ),
    )
  /** A file new in the workspace, or gone from it. */
  const write = async (workspace: string, path: string, text: string | null) => {
    const id = (await new WorkspaceRepository(h.server.db).byKey(workspace))?.id as number
    await new WorkspaceFileRepository(h.server.db).write(id, path, text, 'none')
  }
  const publish = (key: string, more: { rehearse?: boolean } = {}) =>
    send('POST', `${API}/workspaces/${key}/publish`, { accept: ['file-removed'], ...more })
  const published = async (key: string) =>
    (await (await ok(await publish(key))).json()) as { changeId: string; warnings?: string[] }
  const undo = (change: string, by = h) =>
    send('POST', `${API}/changes/${change}/revert`, {}, undefined, by)
  const page = async (name: string) => {
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
    const made = await ok(
      await send('POST', `${V1}/document`, {
        documentType: { id: typeKey },
        template: null,
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await ok(
      await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }),
    )
    return key
  }
  /** The page type given a property in a workspace, which writes `schema/` as it is published. */
  const addProperty = async (workspace: string) => {
    const key = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
    const model = await h.json<{ properties: Array<Record<string, unknown>> }>(
      `${V1}/document-type/${key}`,
    )
    const extra = { id: crypto.randomUUID(), alias: 'extra', name: 'Extra', sortOrder: 9 }
    await ok(
      await send(
        'PUT',
        `${V1}/document-type/${key}`,
        { ...model, properties: [...model.properties, { ...model.properties[0], ...extra }] },
        workspace,
      ),
    )
  }
  const text = (path: string) =>
    existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null
  /** What is left of a publish: a note on disk, which none writes any more, or a file under another name. */
  const notes = () => {
    const folder = join(root, '.crombolo', 'publishing')
    const prepared = ['css', 'components', 'schema'].flatMap((dir) =>
      existsSync(join(root, dir))
        ? readdirSync(join(root, dir), { recursive: true }).map(String)
        : [],
    )
    return [
      ...(existsSync(folder) ? readdirSync(folder) : []),
      ...prepared.filter((name) => /\.(new|gone)$/.test(name)),
    ]
  }
  const state = async (key: string) =>
    (await h.json<{ state: string }>(`${API}/workspaces/${key}`)).state
  const changes = async () =>
    (await h.json<{ items: Array<{ id: string; kind: string }> }>(`${API}/changes`)).items
  return {
    h,
    db: h.server.db,
    root,
    server,
    held,
    send,
    ok,
    opened,
    save,
    write,
    publish,
    published,
    undo,
    page,
    addProperty,
    text,
    notes,
    state,
    changes,
  }
}

const HEADING = 'components/parts/heading.tsx'

/** The answer to the next commit after a publish has written everything is lost. */
function loseTheAnswer(db: Db): () => boolean {
  const commit = db.transaction.bind(db)
  let armed = false
  let lost = false
  const over = atStopPoints((point) => {
    if (point === 'publish:all-written') armed = true
  })
  db.transaction = async (fn) => {
    const before = armed
    const done = await commit(fn)
    if (before || !armed || lost) return done
    lost = true
    over()
    throw new Error('The connection was closed')
  }
  return () => lost
}

describe(`a publish is all live or not at all (${dialectUnderTest}, story 1000)`, () => {
  test('a file that can’t be written leaves those written before it as they were', async () => {
    const s = await site()
    const sale = await s.opened('Sale')
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    await s.write(sale, 'stylesheets/zz/new.css', 'p { color: red; }')
    writeFiles(s.root, { 'css/zz': 'in the way' })
    for (const asked of [{ rehearse: true }, {}]) {
      const answer = await s.publish(sale, asked)
      expect(s.text(HEADING)).toBe(heading('Welcome'))
      expect(s.notes()).toEqual([])
      expect(await s.state(sale)).toBe('open')
      expect(answer.status).toBe(409)
      expect(await answer.text()).toContain(
        'css/zz is a file, where the folder of css/zz/new.css goes. Rename or remove the file.',
      )
    }
    rmSync(join(s.root, 'css', 'zz'))
    await s.published(sale)
    expect(s.text(HEADING)).toBe(heading('Sale'))
  }, 60_000)

  test('nor does an undo that can’t write one', async () => {
    const s = await site({ files: { 'css/zz/old.css': 'p { color: red; }' } })
    const sale = await s.opened('Sale')
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    await s.write(sale, 'stylesheets/zz/old.css', null)
    const { changeId } = await s.published(sale)
    rmSync(join(s.root, 'css', 'zz'), { recursive: true, force: true })
    writeFiles(s.root, { 'css/zz': 'in the way' })
    const { change } = await undo(s.h, changeId)
    const answer = await s.publish(change?.key as string)
    expect(s.text(HEADING)).toBe(heading('Sale'))
    expect(s.notes()).toEqual([])
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('css/zz/old.css')
  }, 60_000)

  test('one that was made is answered so, says what is left, and it is done later', async () => {
    const s = await site({ store: true })
    await s.page('Home')
    const about = await s.page('About')
    const sale = await s.opened('Sale')
    await s.addProperty(sale)
    const document = await s.h.json<Record<string, unknown>>(`${V1}/document/${about}`)
    await s.ok(
      await s.send(
        'PUT',
        `${V1}/document/${about}`,
        { ...document, variants: [{ culture: null, segment: null, name: 'About us' }] },
        sale,
      ),
    )
    if (s.held) s.held.state.down = true
    const { warnings } = await s.published(sale)
    expect(warnings?.join(' ')).toContain('published')
    expect(await s.state(sale)).toBe('published')
    const redirects = await new RedirectRepository(s.db).list({ skip: 0, take: 10 })
    expect(JSON.stringify(redirects)).toContain('/about')

    await s.h.server.runScheduledWorkspaces()
    if (s.held) s.held.state.down = false
    await s.h.server.runScheduledWorkspaces()
    expect(await s.held?.real.read('schema.ts')).toBe(s.text('cache/schema.ts') as string)
    expect(s.text('cache/schema.ts')).not.toBe(SCHEMA_TS)
    expect(s.notes()).toEqual([])
  }, 60_000)

  test('undone before the store has it, none of it comes back', async () => {
    const s = await site({ store: true })
    const sale = await s.opened('Sale')
    await s.addProperty(sale)
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    if (s.held) s.held.state.down = true
    const { changeId } = await s.published(sale)
    await undone(s.h, changeId)
    if (s.held) s.held.state.down = false
    await s.h.server.runScheduledWorkspaces()
    expect(s.text(HEADING)).toBe(heading('Welcome'))
    expect(await s.held?.real.read('schema.ts')).toBe(s.text('cache/schema.ts') as string)
    expect(s.notes()).toEqual([])
  }, 60_000)

  test('a commit whose answer is lost was made: nothing is put back, for a publish and an undo', async () => {
    const s = await site()
    const sale = await s.opened('Sale')
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    const lost = loseTheAnswer(s.db)
    const { changeId } = await s.published(sale)
    expect(lost()).toBe(true)
    expect(s.text(HEADING)).toBe(heading('Sale'))
    expect(await s.state(sale)).toBe('published')
    expect(s.notes()).toEqual([])

    const { change } = await undo(s.h, changeId)
    const again = loseTheAnswer(s.db)
    await s.published(change?.key as string)
    expect(again()).toBe(true)
    expect(s.text(HEADING)).toBe(heading('Welcome'))
    expect(s.notes()).toEqual([])
  }, 60_000)

  test('what another publish has half written is not taken for a change made on disk', async () => {
    const s = await site()
    const sale = await s.opened('Sale')
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    const files = await siteFileSourceFor(s.db, s.h.server.config)
    const look = () => reconcileSiteFiles(s.db, files, { by: 'test' })
    await look()
    let looked: Promise<unknown> | undefined
    const first = await meanwhile(
      'publish:all-written',
      async () => {
        looked = look()
        looked.catch(() => {})
        await Bun.sleep(300)
        throw new FileMergeRefused('Refused at the end.')
      },
      () => s.publish(sale),
    )
    await s.ok(first, 409)
    expect(await looked).toEqual({ taken: false, differences: [] })
    expect(await s.changes()).toEqual([])
    expect(s.text(HEADING)).toBe(heading('Welcome'))
  }, 60_000)

  test('one whose file can’t be put in place stands, and has it once it can', async () => {
    const s = await site()
    const sale = await s.opened('Sale')
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    await s.write(sale, 'stylesheets/zz/new.css', 'p { color: red; }')
    const answer = await meanwhile(
      'publish:to-place',
      async () => {
        rmSync(join(s.root, 'css', 'zz'), { recursive: true, force: true })
        writeFiles(s.root, { 'css/zz': 'in the way' })
      },
      () => s.publish(sale),
    )
    const { warnings } = (await (await s.ok(answer)).json()) as { warnings?: string[] }
    expect(warnings?.join(' ')).toContain('tries again every minute')
    expect(await s.state(sale)).toBe('published')
    const next = await s.opened('Next')
    await s.write(next, 'stylesheets/other.css', 'a { color: red; }')
    const refused = await s.ok(await s.publish(next), 409)
    expect(await refused.text()).toContain('still being put in place')
    expect((await s.changes()).map(({ kind }) => kind)).toEqual(['published-workspace'])

    rmSync(join(s.root, 'css', 'zz'))
    await s.h.server.runScheduledWorkspaces()
    expect(s.text('css/zz/new.css')).toBe('p { color: red; }')
    expect(s.text(HEADING)).toBe(heading('Sale'))
    expect(s.notes()).toEqual([])
    await s.published(next)
    expect((await s.changes()).map(({ kind }) => kind)).toEqual([
      'published-workspace',
      'published-workspace',
    ])
  }, 60_000)

  test('between its commit and its files, the site is drawn as the database has it', async () => {
    const s = await site({
      files: {
        'components/content-types/contentPage.tsx':
          "import Heading from '../parts/heading.tsx'\nexport default () => <main><Heading /></main>\n",
      },
    })
    await s.page('Home')
    const sale = await s.opened('Sale')
    await s.addProperty(sale)
    await s.save('/parts/heading.tsx', heading('Sale'), sale)
    const drawn = async () => {
      const page = await s.h.server.fetch(new Request('http://localhost/'))
      const type = await new ContentTypeRepository(s.db).byAlias('contentPage')
      return [
        page.status,
        (await page.text()).match(/<h1>(\w+)</)?.[1],
        type?.properties.some((p) => p.alias === 'extra'),
        s.text('components/content-types/contentPage.type.ts')?.includes('extra'),
        await s.state(sale),
      ]
    }
    const seen: Record<string, unknown> = {}
    const outside = AsyncLocalStorage.snapshot()
    const over = atStopPoints(async (point) => {
      if (point.startsWith('publish:') && !(point in seen)) {
        seen[point] = null
        if (point === 'publish:all-written') seen[point] = s.text(HEADING)
        else seen[point] = await outside(drawn)
      }
    })
    try {
      await s.published(sale)
    } finally {
      over()
    }
    expect(seen['publish:all-written']).toBe(heading('Welcome'))
    // Another connection has the commit while the locks are held: it is the publish's own.
    expect(seen['publish:to-place']).toEqual([200, 'Welcome', true, false, 'published'])
    expect((seen['publish:file-renamed'] as unknown[])[0]).toBe(200)
    expect(await drawn()).toEqual([200, 'Sale', true, true, 'published'])
  }, 60_000)
})
