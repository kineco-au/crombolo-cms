/**
 * Story 549: a table made here says so on its step, and its rows travel in a change as a
 * file of keyed lines: written from the rows, applied touching only the rows it names,
 * recorded as a change of their own when the site's code wrote them, and carried from one
 * real site to another.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  AuditLog,
  ChangeRepository,
  compileTables,
  type Db,
  defineSiteTables,
  dialectFor,
  LEVELLED,
  openOwner,
  readKeyValue,
  recordedOwner,
  renderStep,
  SETTINGS_LEVELLING,
  SiteFileRepository,
  tableRowsFile,
  tablesDatabase,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { AnonymiseRules } from '@crombolo/transfer'
import { databaseFileText } from '../packages/server/src/database-files.ts'
import { settingsLabel } from '../packages/server/src/settings-files.ts'
import { PERSONAL_SHOWN } from '../packages/server/src/site-tables.ts'
import {
  TABLE_ROWS_LIMIT,
  tableRowsFiles,
  tableRowsPaths,
  tableRowsRefusal,
} from '../packages/server/src/table-rows-files.ts'
import { createWorkspaceSchema } from '../packages/server/src/workspace-schema.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

const siteTables = defineSiteTables([
  {
    name: 'species',
    release: '1.0.0',
    up: (s) => [
      s.createTable(
        'species',
        {
          id: s.integer().primaryKey(),
          name: s.text(),
          seen: s.timestamp().nullable(),
          rare: s.boolean().default(false),
          notes: s.json().nullable(),
          weight: s.decimal(6, 2).nullable(),
        },
        { madeHere: true },
      ),
      s.createTable('sighting', { id: s.uuid().primaryKey(), place: s.text() }),
    ],
  },
])

const SPECIES = tableRowsFile('site', 'species')

describe('story 549: a table says it is made here on its step', () => {
  test('createTable takes the option, and a step without it keeps its checksum', () => {
    const plain = (madeHere?: boolean) =>
      compileTables(
        defineSiteTables([
          {
            name: 'one',
            release: '1.0.0',
            up: (s) =>
              s.createTable(
                'thing',
                { id: s.integer().primaryKey() },
                ...(madeHere === undefined ? [] : [{ madeHere }]),
              ),
          },
        ]),
      )
    const without = plain()
    expect(without.problems).toEqual([])
    expect('madeHere' in (without.steps[0]?.operations[0] ?? {})).toBe(false)
    expect(plain(false).steps[0]?.checksum).toBe(without.steps[0]?.checksum)
    const made = plain(true)
    expect(made.steps[0]?.checksum).not.toBe(without.steps[0]?.checksum)
    expect(made.schema.tables.get('thing')?.madeHere).toBe(true)
    expect(without.schema.tables.get('thing')?.madeHere).toBe(false)
  })

  test('alterTable changes its mind in a later step, runs no SQL, and is checked', () => {
    const compiled = compileTables(
      defineSiteTables([
        {
          name: 'one',
          release: '1.0.0',
          up: (s) => s.createTable('thing', { id: s.integer().primaryKey() }),
        },
        { name: 'two', release: '1.0.0', up: (s) => s.alterTable('thing', { madeHere: true }) },
        { name: 'three', release: '1.0.0', up: (s) => s.alterTable('thing', { madeHere: false }) },
      ]),
    )
    expect(compiled.problems).toEqual([])
    expect(compiled.steps.map((step) => step.kind)).toEqual(['expand', 'expand', 'expand'])
    expect(compiled.steps[1]?.after.tables.get('thing')?.madeHere).toBe(true)
    expect(compiled.schema.tables.get('thing')?.madeHere).toBe(false)
    expect(renderStep(dialectFor('sqlite'), compiled.steps[1] as never)).toEqual([])

    const wrong = compileTables(
      defineSiteTables([
        {
          name: 'one',
          release: '1.0.0',
          up: (s) => s.createTable('thing', { id: s.integer().primaryKey() }, { madeHere: true }),
        },
        { name: 'two', release: '1.0.0', up: (s) => s.alterTable('thing', { madeHere: true }) },
        { name: 'three', release: '1.0.0', up: (s) => s.alterTable('other', { madeHere: true }) },
      ]),
    )
    expect(wrong.problems).toEqual([
      'step "two" says "thing" is made here, which it already is',
      'step "three" alters "other", which does not exist',
    ])
  })

  test('a rows file is named for its owner and table', () => {
    expect(SPECIES).toBe('data/site/species.jsonl')
    expect(settingsLabel(SPECIES)).toBe('The species table')
    expect(settingsLabel(tableRowsFile('shop', 'orders'))).toBe("The shop extension's orders table")
  })
})

/** A site with the tables above, its own folder and the remote protocol on. */
async function site(anonymise?: AnonymiseRules): Promise<Harness & { rows: () => Promise<Db> }> {
  const root = mkdtempSync(join(process.cwd(), 'output', 'table-rows-'))
  dirs.push(root)
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
      database: { tables: siteTables, ...(anonymise ? { anonymise } : {}) },
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  return Object.assign(h, {
    async rows() {
      const place = await recordedOwner(h.server.db, h.server.config, 'site')
      if (!place) throw new Error('The site has no tables.')
      return openOwner(h.server.db, place)
    },
  })
}

type Handle = {
  insertInto(table: string): { values(row: Record<string, unknown>): { execute(): Promise<void> } }
  updateTable(table: string): {
    set(row: Record<string, unknown>): {
      where(c: string, o: '=', v: unknown): { execute(): Promise<void> }
    }
  }
  selectFrom(table: string): {
    selectAll(): {
      orderBy(c: string): { execute(): Promise<Record<string, unknown>[]> }
    }
  }
}
const handleOn = (db: Db) =>
  tablesDatabase(db, compileTables(siteTables).schema) as unknown as Handle

describe(`story 549: a made-here table's rows as a file (${dialectUnderTest})`, () => {
  test('are written from the rows, and applied touching only the rows named', async () => {
    const s = await site()
    const k = handleOn(await s.rows())
    const db = s.server.db
    expect(tableRowsPaths(db)).toEqual([SPECIES])
    expect(await databaseFileText(db, SPECIES)).toBe('')

    await k
      .insertInto('species')
      .values({
        id: 1,
        name: 'Wren',
        seen: new Date('2026-03-01T10:00:00.000Z'),
        rare: true,
        notes: { calls: ['tik'] },
        weight: '9.50',
      })
      .execute()
    await k.insertInto('species').values({ id: 2, name: 'Robin' }).execute()
    await k.insertInto('sighting').values({ id: crypto.randomUUID(), place: 'Garden' }).execute()

    const text = (await databaseFileText(db, SPECIES)) as string
    expect(
      text
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    ).toEqual([
      {
        key: '1',
        row: {
          id: 1,
          name: 'Wren',
          seen: '2026-03-01T10:00:00.000Z',
          rare: true,
          notes: { calls: ['tik'] },
          weight: '9.50',
        },
      },
      {
        key: '2',
        row: { id: 2, name: 'Robin', seen: null, rare: false, notes: null, weight: null },
      },
    ])
    expect(await databaseFileText(db, tableRowsFile('site', 'sighting'))).toBeNull()

    // A row the site's code added since is neither in the change's before nor its after.
    await k.insertInto('species').values({ id: 3, name: 'Kite' }).execute()
    const after = `${text
      .split('\n')
      .filter((line) => !line.includes('"key":"2"'))
      .map((line) => line.replace('"Wren"', '"Jenny wren"'))
      .join('\n')}{"key":"4","row":{"id":4,"name":"Owl","notes":"hoots","rare":false}}\n`
    await db.transaction((tx) => tableRowsFiles.apply(tx, SPECIES, after, text))
    const rows = await k.selectFrom('species').selectAll().orderBy('id').execute()
    expect(rows.map((r) => [r.id, r.name, r.notes])).toEqual([
      [1, 'Jenny wren', { calls: ['tik'] }],
      [3, 'Kite', null],
      [4, 'Owl', 'hoots'],
    ])
    expect(rows[0]?.seen).toEqual(new Date('2026-03-01T10:00:00.000Z'))

    // A file that goes away leaves the rows.
    await db.transaction((tx) => tableRowsFiles.apply(tx, SPECIES, null, after))
    expect(await k.selectFrom('species').selectAll().orderBy('id').execute()).toHaveLength(3)
    // An emptied table is an empty file, and applying it deletes the rows it held.
    const held = (await databaseFileText(db, SPECIES)) as string
    await db.transaction((tx) => tableRowsFiles.apply(tx, SPECIES, '', held))
    expect(await k.selectFrom('species').selectAll().orderBy('id').execute()).toEqual([])
    expect(await databaseFileText(db, SPECIES)).toBe('')
  })

  test("a table this site lacks is refused, naming it; this site's own are not", async () => {
    const s = await site()
    const db = s.server.db
    expect(tableRowsRefusal(db, SPECIES)).toBeUndefined()
    expect(tableRowsRefusal(db, tableRowsFile('site', 'nests'))).toBe(
      'The change carries rows for the table "nests", which this site does not have yet. Bring this site\'s code up to date, then try again.',
    )
    expect(tableRowsRefusal(db, tableRowsFile('shop', 'orders'))).toContain(
      '"orders" of the shop extension',
    )
  })
})

describe(`story 549: a table past the limit (${dialectUnderTest})`, () => {
  test('is left out, and said as a note on a merge that stops nothing', async () => {
    const s = await site()
    const db = s.server.db
    const k = handleOn(await s.rows())
    await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
    const was = TABLE_ROWS_LIMIT.bytes
    TABLE_ROWS_LIMIT.bytes = 40
    try {
      expect(await databaseFileText(db, SPECIES)).toBeNull()
      const workspace = await new WorkspaceRepository(db).open({
        name: 'Mine',
        ownerKey: crypto.randomUUID(),
        quiet: true,
      })
      const plan = await createWorkspaceSchema(db, s.server.config, {
        nodeId: 'node',
        nodeState: { version: '1.0.0', revision: '0' },
      }).plan(workspace.id)
      expect(plan.items.filter((i) => i.kind === 'rows-left-out')).toEqual([
        {
          id: `rows-left-out:${SPECIES}`,
          kind: 'rows-left-out',
          class: 'none',
          subject: SPECIES,
          accept: false,
          says: 'The species table has more rows than a change carries (16 MB), so they were left out.',
        },
      ])
      expect(plan.refusals).toEqual([])
    } finally {
      TABLE_ROWS_LIMIT.bytes = was
    }
    expect(await databaseFileText(db, SPECIES)).toContain('"Wren"')
  })
})

describe(`story 549: rows the site's code wrote are a change of their own (${dialectUnderTest})`, () => {
  test("as a person's next edit opens, and once, recorded outside the back office", async () => {
    const s = await site()
    const db = s.server.db
    const k = handleOn(await s.rows())
    await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
    const changes = new ChangeRepository(db)
    const edit = await changes.begin({ kind: 'edit', name: null, madeBy: 'someone' })
    const all = (await changes.list()).items
    const outside = all.find((c) => c.kind === 'outside')
    expect(outside).toBeDefined()
    const items = await changes.itemsOf(outside?.id as string)
    expect(items.map((i) => [i.path, i.kind])).toEqual([[SPECIES, 'file-changed']])
    expect(await changes.itemsOf(edit)).toEqual([])
    expect((await new SiteFileRepository(db).list()).has(SPECIES)).toBe(true)

    await changes.begin({ kind: 'edit', name: null, madeBy: 'someone else' })
    expect((await changes.list()).items.filter((c) => c.kind === 'outside')).toHaveLength(1)
  })

  test('the first time after the upgrade, taken quietly and carried whole by the next edit', async () => {
    const s = await site()
    const db = s.server.db
    // As a site from before 549: the list kept, without the rows.
    await new SiteFileRepository(db).set([[SPECIES, null]])
    await db.q
      .deleteFrom('key_value')
      .where('key', '=', 'Crombolo.SiteFiles.TableRowsTaken')
      .execute()
    const k = handleOn(await s.rows())
    await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
    const changes = new ChangeRepository(db)
    const edit = await changes.begin({ kind: 'edit', name: null, madeBy: 'someone' })
    expect((await changes.list()).items.some((c) => c.kind === 'outside')).toBe(false)
    expect((await changes.itemsOf(edit)).map((i) => [i.path, i.kind, i.before])).toEqual([
      [SPECIES, LEVELLED, null],
    ])
    expect(await readKeyValue(db, SETTINGS_LEVELLING)).toBeUndefined()
  })
})

const remote = (h: Harness, path: string, init: RequestInit = {}) =>
  h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

/**
 * The rows the site's code wrote on a source site, as the change they make, taken as bytes.
 * Two sites cannot share one Postgres schema in a test: the source first, then the target.
 */
async function rowsChange() {
  const source = await site()
  const k = handleOn(await source.rows())
  await k.insertInto('species').values({ id: 1, name: 'Wren', rare: true }).execute()
  await k.insertInto('species').values({ id: 2, name: 'Robin' }).execute()
  await new ChangeRepository(source.server.db).begin({ kind: 'edit', name: null, madeBy: 'a' })
  const made = (await new ChangeRepository(source.server.db).list()).items.find(
    (c) => c.kind === 'outside',
  )
  const taken = await remote(source, `changes/${made?.id}/bundle`)
  expect(taken.status, await taken.clone().text()).toBe(200)
  const bundle = {
    bytes: new Uint8Array(await taken.arrayBuffer()),
    sha: taken.headers.get('crombolo-sha256') as string,
  }
  open.splice(open.indexOf(source), 1)
  await source.db.close()
  return bundle
}

const sent = (target: Harness, bundle: { bytes: Uint8Array; sha: string }, query = '') =>
  remote(target, `changes${query}`, {
    method: 'PUT',
    body: bundle.bytes as Uint8Array<ArrayBuffer>,
    headers: { 'crombolo-sha256': bundle.sha, 'content-type': 'application/gzip' },
  })

describe(`story 549: a change carries rows to another site (${dialectUnderTest})`, () => {
  test('rows made on one real site arrive on another, its own rows kept', async () => {
    const bundle = await rowsChange()
    const target = await site()
    const there = handleOn(await target.rows())
    expect(await there.selectFrom('species').selectAll().orderBy('id').execute()).toEqual([])
    await there.insertInto('species').values({ id: 9, name: 'Heron' }).execute()
    const applied = await sent(target, bundle, '?publish=true')
    expect(applied.status, await applied.clone().text()).toBe(200)
    const rows = await there.selectFrom('species').selectAll().orderBy('id').execute()
    expect(rows.map((r) => [r.id, r.name, r.rare])).toEqual([
      [1, 'Wren', true],
      [2, 'Robin', false],
      [9, 'Heron', false],
    ])
  }, 60_000)

  test('staged on a locked site, a row it holds otherwise is a finding, and the change wins', async () => {
    const bundle = await rowsChange()
    const target = await site()
    target.server.config.contentEditing = 'locked'
    const there = handleOn(await target.rows())
    await there.insertInto('species').values({ id: 2, name: 'Robin here' }).execute()
    const staged = await sent(target, bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const merge = (accept: string[]) =>
      target.call(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accept }),
      })
    const refused = await merge([])
    expect(await refused.text()).toContain('The species table: 1 row(s) here differ')
    const merged = await merge(['settings-overwritten'])
    expect(merged.status, await merged.clone().text()).toBe(200)
    const rows = await there.selectFrom('species').selectAll().orderBy('id').execute()
    expect(rows.map((r) => [r.id, r.name])).toEqual([
      [1, 'Wren'],
      [2, 'Robin'],
    ])
  }, 60_000)
})

/** Someone who looks after content, in a group of their own with these verbs besides. */
async function editor(h: Harness, alias: string, verbs: string[] = []) {
  const made = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections: ['Umb.Section.Content'],
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: ['Crombolo.Remote.Pull', ...verbs],
    permissions: [],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
  open.push(signed)
  return signed
}

const hiddenShown = (h: Harness) =>
  new AuditLog(h.server.db).query({ action: PERSONAL_SHOWN }, { skip: 0, take: 50 })

describe(`story 855: a change's rows hide personal details (${dialectUnderTest})`, () => {
  const API = `${BACKOFFICE}/crombolo/api`
  const row = (id: number, name: string, place = 1) =>
    `{"key":"${id}","row":{"id":${id},"name":"${name}","rare":false,"weight":"${place}.00"}}\n`

  test('in Changes, on the remote and against the rows now, but for who may see them', async () => {
    const s = await site({ species: { name: 'scrub' } })
    const db = s.server.db
    const k = handleOn(await s.rows())
    await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
    await new ChangeRepository(db).begin({ kind: 'edit', name: null, madeBy: 'a' })
    const made = (await new ChangeRepository(db).list()).items.find((c) => c.kind === 'outside')
    await k.updateTable('species').set({ name: 'Robin' }).where('id', '=', 1).execute()

    const plain = await editor(s, 'plainEditor')
    const paths = [
      `${API}/changes/${made?.id}`,
      `${API}/changes/${made?.id}/compare?path=${SPECIES}`,
      `${REMOTE_API_PATH}/environments/production/changes/${made?.id}`,
    ]
    for (const path of paths) {
      const answered = await plain.call(path)
      const text = await answered.text()
      expect([path, answered.status]).toEqual([path, 200])
      expect(text).toContain('hidden')
      expect(text).toContain('rare')
      expect(text).not.toMatch(/Wren|Robin/)
    }
    expect((await hiddenShown(s)).total).toBe(0)

    const trusted = await editor(s, 'trustedEditor', ['Crombolo.Tables.Personal'])
    for (const path of paths) expect(await (await trusted.call(path)).text()).toContain('Wren')
    const seen = await hiddenShown(s)
    expect(seen.total).toBe(3)
    expect(seen.items[0]?.detail).toStartWith(
      'trustedEditor@example.com saw name of species (1 row)',
    )
    // Story 908: nor is the change taken away, but by whoever may see them.
    const bundle = `${REMOTE_API_PATH}/environments/production/changes/${made?.id}/bundle`
    const taken = await plain.call(bundle)
    expect(taken.status).toBe(403)
    expect(await taken.text()).not.toMatch(/Wren|Robin/)
    expect((await trusted.call(bundle)).status).toBe(200)
  }, 60_000)

  test('in a workspace: what it changed, what both changed and what it would merge', async () => {
    const s = await site({ species: { name: 'scrub' } })
    const db = s.server.db
    const k = handleOn(await s.rows())
    await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
    const plain = await editor(s, 'plainEditor')
    const opened = await plain.post(`${API}/workspaces`, { name: 'Birds' })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const { key } = (await opened.json()) as { key: string }
    const workspace = await new WorkspaceRepository(db).byKey(key)
    await new WorkspaceFileRepository(db).rebase(
      workspace?.id as number,
      SPECIES,
      row(1, 'Goldcrest'),
      row(1, 'Firecrest', 2),
    )
    const at = `${API}/workspaces/${key}`
    const secret = /Wren|Goldcrest|Firecrest/
    for (const path of [
      `changes/diff?path=${SPECIES}`,
      'files',
      'diff',
      'diff?against=base',
      'conflicts',
      'publish',
    ]) {
      const answered = await plain.call(`${at}/${path}`)
      const text = await answered.text()
      expect([path, answered.status]).toEqual([path, 200])
      expect([path, secret.exec(text)?.[0]]).toEqual([path, undefined])
      expect(text).toContain(SPECIES)
    }
    const asked = await plain.post(`${at}/changes/update`, { path: SPECIES })
    expect(await asked.text()).not.toMatch(secret)
    // Story 902: nor taken to another site, but by whoever may see them.
    const taken = await plain.call(
      `${REMOTE_API_PATH}/environments/production/workspaces/${key}/change`,
    )
    expect(taken.status).toBe(403)
    expect(await taken.text()).not.toMatch(secret)
    // Nor is a text written over what they were not shown.
    for (const answered of [
      await plain.post(`${at}/files/resolve`, { path: SPECIES, text: row(1, 'Mine') }),
      await plain.post(`${at}/changes/update`, {
        path: SPECIES,
        answers: { 'lines:0': { text: row(1, 'Mine') } },
      }),
    ])
      expect(answered.status, await answered.clone().text()).toBe(403)
    expect((await hiddenShown(s)).total).toBe(0)
  }, 60_000)

  test('a table with no rule, or kept, is shown as it was', async () => {
    for (const rules of [undefined, { species: 'keep' } as const]) {
      const s = await site(rules)
      const db = s.server.db
      const k = handleOn(await s.rows())
      await k.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
      await new ChangeRepository(db).begin({ kind: 'edit', name: null, madeBy: 'a' })
      const made = (await new ChangeRepository(db).list()).items.find((c) => c.kind === 'outside')
      const plain = await editor(s, 'plainEditor')
      expect(await (await plain.call(`${API}/changes/${made?.id}`)).text()).toContain('Wren')
      expect((await hiddenShown(s)).total).toBe(0)
      await s.db.close()
    }
  }, 60_000)
})
