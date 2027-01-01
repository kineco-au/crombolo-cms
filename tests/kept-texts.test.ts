/** Story 924: a text stored is never deleted before it is named, whoever collects meanwhile. */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ChangeRepository,
  connect,
  type Db,
  DbDate,
  fileHash,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { moveWorkspaceFiles } from '../packages/cli/src/support/upgrade-layout.ts'
import { applyWorkspaces } from '../packages/cli/src/support/upgrade-workspaces.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { heldApart } from './support/held-apart.ts'

const open: Db[] = []
afterEach(async () => {
  for (const db of open.splice(0).reverse()) await db.close()
})

const BINNED = '0f6b5a52-7a0e-4c38-9d0e-3f2b8a4c9311'
const VIEW = 'components/content-types/contentPage.tsx'
const TEXT = 'export default () => <main>Sale</main>\n'
const NEXT = 'export default () => <main>Summer sale</main>\n'

/** A site, and the connection another server collects on: its own on Postgres. */
async function site() {
  const db = await migratedDb()
  open.push(db)
  const beside = dialectUnderTest === 'postgres' ? await connect() : db
  if (beside !== db) open.push(beside)
  const made = await new WorkspaceRepository(db).open({
    name: 'Spring sale',
    ownerKey: crypto.randomUUID(),
    quiet: true,
  })
  return { db, beside, id: made.id }
}

/** A text kept already that nothing names, as an earlier save leaves it. */
const left = (db: Db, ...texts: string[]) =>
  db.q
    .insertInto('file_blob')
    .values(texts.map((text) => ({ hash: fileHash(text), text, size: Buffer.byteLength(text) })))
    .execute()

/** Every place that names a text which is not there. */
async function lost(db: Db): Promise<string[]> {
  const kept = new Set(
    (await db.q.selectFrom('file_blob').select('hash').execute()).map((r) => r.hash),
  )
  const named = [
    ...(await db.q
      .selectFrom('workspace_file')
      .select(['path', 'hash', 'base_hash as other'])
      .execute()),
    ...(await db.q
      .selectFrom('change_item')
      .select(['path', 'before_hash as hash', 'after_hash as other'])
      .execute()),
    ...(await db.q.selectFrom('site_file').select(['path', 'hash', 'hash as other']).execute()),
    ...(await db.q
      .selectFrom('file_tree_entry')
      .select(['path', 'hash', 'hash as other'])
      .execute()),
  ]
  return named.flatMap((r) => [r.hash, r.other].filter((h) => h && !kept.has(h)).map(() => r.path))
}

const collect = (db: Db) => new WorkspaceFileRepository(db).collect()

const POST_BEFORE = 'components/pages/post.type.ts'

/** Each place that stores a text and names it, and the texts it stores. */
const PLACES: Array<{
  name: string
  texts: string[]
  before?: (db: Db, id: number) => Promise<unknown>
  act: (db: Db, id: number) => Promise<unknown>
}> = [
  {
    name: 'a file saved in a workspace',
    texts: [TEXT],
    act: (db, id) => new WorkspaceFileRepository(db).write(id, VIEW, TEXT, 'none'),
  },
  {
    name: 'a file saved again in a workspace',
    texts: [NEXT],
    before: (db, id) => new WorkspaceFileRepository(db).write(id, VIEW, TEXT, 'none'),
    act: (db, id) => new WorkspaceFileRepository(db).write(id, VIEW, NEXT, 'none'),
  },
  {
    name: "Main's files as a workspace opens",
    texts: [TEXT, NEXT],
    act: (db, id) =>
      new WorkspaceFileRepository(db).snapshot(
        id,
        new Map([
          [VIEW, TEXT],
          ['stylesheets/site.css', NEXT],
        ]),
      ),
  },
  {
    name: "a file brought to Main's",
    texts: [NEXT],
    act: (db, id) => new WorkspaceFileRepository(db).follow(id, VIEW, { text: NEXT }),
  },
  {
    name: 'a file updated from Main',
    texts: [TEXT, NEXT],
    act: (db, id) => new WorkspaceFileRepository(db).rebase(id, VIEW, TEXT, NEXT),
  },
  {
    name: "a workspace's file reworded",
    texts: [NEXT],
    before: (db, id) => new WorkspaceFileRepository(db).write(id, VIEW, TEXT, 'none'),
    act: (db) => new WorkspaceFileRepository(db).reword(VIEW, () => NEXT),
  },
  {
    name: "the site's files listed for the first time",
    texts: [TEXT],
    act: (db) => new SiteFileRepository(db).take(new Map([[VIEW, TEXT]])),
  },
  {
    name: "the site's list set",
    texts: [NEXT],
    before: (db) => new SiteFileRepository(db).take(new Map([[VIEW, TEXT]])),
    act: (db) => new SiteFileRepository(db).set([[VIEW, NEXT]]),
  },
  {
    name: 'a recorded change',
    texts: [TEXT, NEXT],
    act: async (db) => {
      const changes = new ChangeRepository(db)
      const id = await changes.begin({ kind: 'merge', name: 'Sale', madeBy: null })
      await changes.item(id, {
        path: 'schema/schema.ts',
        kind: 'file-changed',
        class: 'none',
        before: TEXT,
        after: NEXT,
      })
    },
  },
  {
    name: 'a recorded change of many files',
    texts: [TEXT, NEXT],
    act: async (db) => {
      const changes = new ChangeRepository(db)
      const id = await changes.begin({ kind: 'merge', name: 'Sale', madeBy: null })
      await changes.items(id, [
        { path: VIEW, kind: 'file-changed', class: 'none', before: TEXT, after: NEXT },
      ])
    },
  },
  {
    name: 'a second edit of one file in Main',
    texts: [NEXT],
    before: (db) =>
      new ChangeRepository(db).recordEdit('someone', {
        path: VIEW,
        kind: 'file-added',
        class: 'none',
        before: null,
        after: TEXT,
      }),
    act: (db) =>
      new ChangeRepository(db).recordEdit('someone', {
        path: VIEW,
        kind: 'file-changed',
        class: 'none',
        before: TEXT,
        after: NEXT,
      }),
  },
  {
    name: 'what was below an item deleted from the recycle bin',
    texts: ['{"name":"Top","below":true}'],
    before: async (db) => {
      const changes = new ChangeRepository(db)
      const id = await changes.begin({ kind: 'merge', name: 'Sale', madeBy: null })
      await changes.item(id, {
        path: `pages/${BINNED}`,
        kind: 'page',
        class: 'none',
        before: '{"name":"Top"}',
        after: null,
      })
    },
    act: async (db) => {
      const changes = new ChangeRepository(db)
      const { items } = await changes.list()
      await changes.keptWith(items[0]?.id as string, BINNED, { items: [], inBin: [] })
    },
  },
  {
    name: "a recorded change's file reworded",
    texts: [NEXT],
    before: async (db) => {
      const changes = new ChangeRepository(db)
      const id = await changes.begin({ kind: 'merge', name: 'Sale', madeBy: null })
      await changes.item(id, {
        path: VIEW,
        kind: 'file-added',
        class: 'none',
        before: null,
        after: TEXT,
      })
    },
    act: (db) => new ChangeRepository(db).reword(VIEW, () => NEXT),
  },
  {
    name: 'a workspace converted by `upgrade definitions`',
    texts: [TEXT, NEXT],
    act: (db, id) =>
      applyWorkspaces(
        db,
        {
          open: [],
          refused: [],
          conversions: [
            {
              id,
              key: '',
              name: 'Spring sale',
              changed: 1,
              rows: [{ path: VIEW, base: TEXT, now: NEXT, class: 'none' }],
            } as never,
          ],
        },
        [],
      ),
  },
  {
    name: 'a workspace moved by `upgrade definitions`',
    texts: ["import '../../content-types/post.type.ts'\n"],
    before: (db, id) =>
      new WorkspaceFileRepository(db).write(
        id,
        'components/shared/list.tsx',
        "import '../pages/post.type.ts'\n",
        'none',
      ),
    act: (db) =>
      moveWorkspaceFiles(
        db,
        { siteDir: '/site', schemaDir: '/site/schema', componentsDir: '/site/components' },
        new Map([
          [`/site/${POST_BEFORE}`, '/site/components/content-types/post.type.ts'],
          ['/site/components/shared/list.tsx', '/site/components/lists/shared/list.tsx'],
        ]),
      ),
  },
]

describe(`a text stored while another server collects (${dialectUnderTest})`, () => {
  for (const place of PLACES)
    for (const [how, already] of [
      ['new', false],
      ['already there, named by nothing', true],
    ] as const)
      test(`${place.name}: ${how}`, async () => {
        const { db, beside, id } = await site()
        await place.before?.(db, id)
        await collect(db)
        if (already) await left(db, ...place.texts)
        const moments = await heldApart(
          db,
          () => collect(beside),
          () => place.act(db, id),
        )
        expect(moments).toBeGreaterThan(0)
        const kept = await db.q
          .selectFrom('file_blob')
          .select('text')
          .where('hash', 'in', place.texts.map(fileHash))
          .execute()
        expect(kept.map((r) => r.text).sort()).toEqual([...place.texts].sort())
        expect(await lost(db)).toEqual([])
      })

  test('what nothing names is still collected, and a discard leaves none of its own', async () => {
    const { db, id } = await site()
    const files = new WorkspaceFileRepository(db)
    await files.write(id, VIEW, TEXT, 'none')
    await files.write(id, VIEW, NEXT, 'none')
    await db.transaction((tx) => new WorkspaceRepository(tx).discard(id, null))
    expect(await db.q.selectFrom('file_blob').select('hash').execute()).toEqual([])
  })

  test('two saves of the same new text at once both succeed', async () => {
    const { db, beside, id } = await site()
    const other = await new WorkspaceRepository(db).open({
      name: 'Summer',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    let saved = false
    await heldApart(
      db,
      async () => {
        if (saved) return
        saved = true
        await new WorkspaceFileRepository(beside).write(other.id, VIEW, TEXT, 'none')
      },
      () => new WorkspaceFileRepository(db).write(id, VIEW, TEXT, 'none'),
    )
    for (const workspace of [id, other.id])
      expect((await new WorkspaceFileRepository(db).files(workspace)).get(VIEW)).toBe(TEXT)
  })
})

/** How a server of 0.115.0 collects: one statement, in no transaction, with no lock. */
const collectAsBefore = (db: Db) =>
  db.exec(
    `DELETE FROM file_blob WHERE ${[
      ['workspace_file', 'hash'],
      ['workspace_file', 'base_hash'],
      ['change_item', 'before_hash'],
      ['change_item', 'after_hash'],
      ['site_file', 'hash'],
      ['file_tree_entry', 'hash'],
    ]
      .map(([t, c]) => `hash NOT IN (SELECT ${c} FROM ${t} WHERE ${c} IS NOT NULL)`)
      .join(' AND ')}`,
  )

describe(`beside a server of an earlier release (${dialectUnderTest})`, () => {
  const older = (db: Db) =>
    db.q
      .insertInto('server')
      .values({ node_id: 'older', crombolo_version: '0.114.0', last_seen: DbDate.toDb(new Date()) })
      .execute()

  test('what it has stored and not named yet is not collected here, until it has gone', async () => {
    const { db } = await site()
    await older(db)
    await left(db, TEXT)
    await collect(db)
    expect(await db.q.selectFrom('file_blob').select('text').execute()).toEqual([{ text: TEXT }])
    await db.q
      .updateTable('server')
      .set({ last_seen: DbDate.toDb(new Date(Date.now() - 600_000)) })
      .execute()
    await collect(db)
    expect(await db.q.selectFrom('file_blob').select('text').execute()).toEqual([])
  })

  for (const already of [false, true])
    test(`a save here outlives its collecting, the text ${already ? 'there already' : 'new'}`, async () => {
      const { db, beside, id } = await site()
      await older(db)
      if (already) await left(db, TEXT)
      await heldApart(
        db,
        // On SQLite it is another program, which waits for the file as a transaction does.
        () => beside.transaction((tx) => collectAsBefore(tx)),
        () => new WorkspaceFileRepository(db).write(id, VIEW, TEXT, 'none'),
      )
      expect(await lost(db)).toEqual([])
    })
})

describe('one way to store and collect', () => {
  const KEPT = 'packages/data/src/repositories/kept-texts.ts'
  const sources = [...new Bun.Glob('packages/*/src/**/*.ts').scanSync('.')].filter(
    (path) => !path.includes('/schema/') && path !== KEPT && !path.endsWith('.gen.ts'),
  )
  const matching = async (pattern: RegExp) => {
    const found = new Map<string, number>()
    for (const path of sources) {
      const n = [...(await Bun.file(path).text()).matchAll(pattern)].length
      if (n > 0) found.set(path, n)
    }
    return Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1)))
  }

  test('nothing but kept-texts.ts reads, stores or deletes a text', async () => {
    expect(await matching(/file_blob['"\s]/g)).toEqual({
      // Reads the old lists of the site's files, for what a type was called.
      'packages/data/src/repositories/served-changes.ts': 1,
    })
  })

  test('what names a text is known: a new place names it inside `namingTexts`', async () => {
    const names =
      /(?:insertInto|updateTable)\(\s*'(?:workspace_file|change_item|site_file|file_tree_entry)'|(?:INSERT INTO|UPDATE)\s+(?:workspace_file|change_item|site_file|file_tree_entry)\b/g
    expect(await matching(names)).toEqual({
      'packages/cli/src/support/upgrade-layout.ts': 1,
      'packages/cli/src/support/upgrade-workspaces.ts': 1,
      // Two hand on a text its row already names: what a start-up found, taken into a declared import.
      'packages/data/src/repositories/changes.ts': 7,
      'packages/data/src/repositories/site-files.ts': 3,
      'packages/data/src/repositories/workspace-files.ts': 6,
      'packages/server/src/workspace-copy.ts': 1,
    })
  })
})
