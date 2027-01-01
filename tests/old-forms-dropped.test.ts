/**
 * Story 765: migration 162 drops what the forms of before 0.109.0 left in the database, and an
 * upgrade is refused, before a step runs or a backup is taken, while any of them is still in use.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  type Db,
  DbDate,
  formsTablesDroppedMigration,
  hasColumn,
  linkedWorkspacesMigration,
  MIGRATION_STATE_KEY,
  migrate,
  oldFormsHeld,
  planUpgrade,
  readLedger,
  readState,
  STATE_ENTRY_WORK,
  STATE_KEPT_PLACES,
  STATE_SITE_FILES,
  UpgradeRefusedError,
} from '@crombolo/data'
import { bootstrapDatabase, installDatabase, loadConfig } from '@crombolo/server'
import { recorded } from './support/converted-site.ts'
import {
  dialectUnderTest,
  freshDb,
  migratedDb,
  undoFormHandlerNames,
  undoFormsPlaceRetired,
  undoFormsTablesDropped,
  undoFormTypes,
  undoPageTemplatesDropped,
} from './support/db.ts'
import { queueHandlerRun } from './support/handler-runs.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'

setDefaultTimeout(180_000)

const open: Db[] = []
const folders: string[] = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => {})
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const at = (db: Db, state: string) =>
  db.exec('UPDATE key_value SET value = ? WHERE key = ?', [state, MIGRATION_STATE_KEY])

/** A current database, back as 0.108.0 left it. */
async function as108(db: Db): Promise<void> {
  await undoFormTypes(db)
  await at(db, linkedWorkspacesMigration.to)
}

const node = async (db: Db, text: string, type: string, parent = -1) => {
  const key = crypto.randomUUID()
  await db.exec(
    `INSERT INTO node (unique_id, parent_id, level, path, sort_order, trashed, node_object_type, text, create_date)
     VALUES (?, ?, 1, '-1', 0, ?, ?, ?, ?)`,
    [key, parent, db.dialect.name === 'postgres' ? false : 0, type, text, DbDate.toDb(new Date())],
  )
  const [row] = await db.query<{ id: number }>('SELECT id FROM node WHERE unique_id = ?', [key])
  return row?.id as number
}

/** The type the "Contact us" form had for its Library forms, as 0.108.0 made it, in "Forms". */
async function typeOfForm(db: Db): Promise<{ type: number; folder: number }> {
  const type = recorded<Parameters<ContentTypeRepository['save']>[0]>('library-type')
  await new ContentTypeRepository(db).save({ ...type, properties: [], containers: [] })
  const [made] = await db.query<{ id: number }>('SELECT id FROM node WHERE unique_id = ?', [
    type.key,
  ])
  const folder = await node(db, 'Forms', ObjectTypes.DocumentTypeContainer)
  await db.exec('UPDATE node SET parent_id = ? WHERE id = ?', [folder, made?.id as number])
  return { type: made?.id as number, folder }
}
const madeFromForm = (db: Db, type: number) =>
  db.exec("UPDATE content_type SET form_key = 'contact' WHERE node_id = ?", [type])

async function libraryForm(db: Db, type: number, name = 'Sales'): Promise<void> {
  const id = await node(db, name, ObjectTypes.Element)
  await db.exec('INSERT INTO content (node_id, content_type_id) VALUES (?, ?)', [id, type])
}

/** Every row of every table, and which tables and columns there are. */
async function whole(db: Db): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  const tables = await db.query<{ name: string }>(db.dialect.tableNames)
  for (const { name } of tables.sort((a, b) => a.name.localeCompare(b.name)))
    out[name] = (await db.query(`SELECT * FROM "${name}"`)).map((row) => JSON.stringify(row)).sort()
  return out
}

const OLD_TABLES = ['form_handler_run', 'form_handler_secret'] as const
async function gone(db: Db): Promise<void> {
  const names = (await db.query<{ name: string }>(db.dialect.tableNames)).map(({ name }) => name)
  for (const table of OLD_TABLES) expect(names).not.toContain(table)
  expect(await hasColumn(db, 'content_type', 'form_key')).toBe(false)
  // Entries from before are still filtered by it (story 752).
  expect(await hasColumn(db, 'form_entry', 'library_key')).toBe(true)
}

/** What a database can still hold of the forms of before, and what each is called. */
const HELD: ReadonlyArray<[what: string, hold: (db: Db) => Promise<string[]>]> = [
  [
    'a Library form',
    async (db) => {
      const { type } = await typeOfForm(db)
      await libraryForm(db, type)
      await as108(db)
      await madeFromForm(db, type)
      return ['the Library form "Sales"', 'install 0.109.0', 'crombolo upgrade check --fix']
    },
  ],
  [
    'a handler still waiting',
    async (db) => {
      await as108(db)
      const id = await queueHandlerRun(db)
      return ['"Tell the team" of the form "contact" is still waiting', `crombolo jobs drop ${id}`]
    },
  ],
  [
    'a handler that is running',
    async (db) => {
      await as108(db)
      const id = await queueHandlerRun(db, { state: 'running' })
      return [`"Tell the team" of the form "contact" is running (${id}): wait until it is done`]
    },
  ],
  [
    'a workflow still waiting, as 0.92.0 and before queued one',
    async (db) => {
      await undoFormsPlaceRetired(db)
      await undoPageTemplatesDropped(db)
      await undoFormHandlerNames(db)
      await at(db, STATE_SITE_FILES)
      const now = DbDate.toDb(new Date())
      await db.exec(
        `INSERT INTO form_workflow_run (id, form_key, form_alias, workflow_name, workflow_type, run_on,
           payload, state, attempts, run_after, create_date, update_date)
         VALUES ('run-1', 'form-1', 'contactUs', 'Write to them', 'sendEmail', 'submit', '[]',
           'pending', 0, ?, ?, ?)`,
        [now, now, now],
      )
      return [
        '"Write to them" of the form "contactUs" is still waiting',
        'crombolo jobs drop run-1',
      ]
    },
  ],
]

describe(`migration 162 (${dialectUnderTest}, story 765)`, () => {
  test('is a contract of 0.110.0, naming the expands that added what it drops', () => {
    expect(formsTablesDroppedMigration).toMatchObject({
      kind: 'contract',
      release: '0.110.0',
      contracts: ['AddFormWorkflowRuns', 'AddFormWorkflowSecrets', 'AddFormLibrary'],
    })
  })

  for (const [what, hold] of HELD)
    test(`${what} is refused by name before any step, and the database is as it was`, async () => {
      const db = await migratedDb()
      open.push(db)
      const says = await hold(db)
      const before = await whole(db)
      const refused = await migrate(db, cromboloPlan).catch((error) => error)
      expect(refused).toBeInstanceOf(UpgradeRefusedError)
      expect(refused.message).toContain('nothing was changed')
      for (const words of says) expect(refused.message).toContain(words)
      expect(await whole(db)).toEqual(before)
      // Postgres is shared, and is not as its ledger says: the next test rebuilds it.
      await (await freshDb()).close()
    })

  test('each of several is named', async () => {
    const db = await migratedDb()
    open.push(db)
    const { type } = await typeOfForm(db)
    await libraryForm(db, type)
    await libraryForm(db, type, 'Support')
    await undoFormsTablesDropped(db)
    await at(db, STATE_ENTRY_WORK)
    await madeFromForm(db, type)
    await queueHandlerRun(db)
    await queueHandlerRun(db, { state: 'done' })
    const held = await oldFormsHeld(db)
    expect(held.library.map(({ name }) => name)).toEqual(['Sales', 'Support'])
    expect(held.runs).toHaveLength(1)
    const refused = await migrate(db, cromboloPlan).catch((error) => error)
    expect(refused.reasons).toHaveLength(3)
    await (await freshDb()).close()
  })

  test('a start in development is refused the same, and changes nothing', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'old-forms-'))
    folders.push(dir)
    const config = loadConfig({
      dialect: dialectUnderTest,
      sqliteFile: join(dir, 'site.sqlite'),
      schemaDir: join(dir, 'schema'),
      componentsDir: join(dir, 'components'),
      mediaDir: join(dir, 'media'),
      logsDir: join(dir, 'logs'),
      development: true,
    })
    await (await freshDb()).close()
    const { db } = await bootstrapDatabase(config)
    open.push(db)
    await as108(db)
    await queueHandlerRun(db)
    const before = await whole(db)
    const refused = await bootstrapDatabase(config).then(
      async (boot) => boot.db.close(),
      (error) => error,
    )
    expect(refused).toBeInstanceOf(UpgradeRefusedError)
    expect(await whole(db)).toEqual(before)
    await (await freshDb()).close()
  })

  test('a site of 0.108.0 with none of these is upgraded in one step, finished runs and all', async () => {
    const db = await migratedDb()
    open.push(db)
    await as108(db)
    await queueHandlerRun(db, { state: 'done' })
    await queueHandlerRun(db, { state: 'failed' })
    await db.exec(
      `INSERT INTO form_handler_secret (form_key, handler_key, header, sealed, url, set_at)
       VALUES ('contact', 'tell', 'Authorization', 'sealed', 'https://crm.example', ?)`,
      [DbDate.toDb(new Date())],
    )
    expect((await migrate(db, cromboloPlan)).applied).toEqual([
      'AddFormTypes',
      'MarkSensitiveAnswers',
      'EmptyFormHandlerRuns',
      'AddEntryWork',
      'DropOldForms',
      'AddWorkspaceHolds',
      'AddWorkspaceNowLive',
      'AddPublishedNames',
      'AddWorkspaceGoLive',
      'AddScheduledClashes',
      'AddWorkspaceReleases',
      'AddDeveloperReports',
      'AddSessionSignedInWith',
      'AddExtensionJobs',
      'AddMediaLanguages',
      'AddCustomTablesNames',
      'AddRejectionThreads',
      'AddPersonPictures',
      'AddUserHandles',
      'AddKeptBases',
      'RestoredAsDrafts',
      'AddFoldersInBin',
      'AddCompositionOrder',
      'KeepValuesAsTheyAre',
      'AddChangesOnly',
      'AddWorkspaceUntil',
      'AddMovedFromMain',
      'AddPublishRequests',
      'AddUnfinishedWork',
      'AddServerPlace',
      'AddPublicBlobs',
      'AddChangeJobs',
      'AddKeptPlaces',
    ])
    expect(await readState(db)).toBe(STATE_KEPT_PLACES)
    expect((await readLedger(db)).find((step) => step.name === 'DropOldForms')).toMatchObject({
      kind: 'contract',
    })
    await gone(db)
    expect(await oldFormsHeld(db)).toEqual({ library: [], runs: [] })
  })

  test('a converted site loses the types its forms had, and the folder that held only them', async () => {
    const db = await migratedDb()
    open.push(db)
    const { type, folder } = await typeOfForm(db)
    const own = await node(db, 'Forms', ObjectTypes.DocumentTypeContainer)
    await undoFormsTablesDropped(db)
    await at(db, STATE_ENTRY_WORK)
    await madeFromForm(db, type)
    await migrate(db, cromboloPlan)
    await gone(db)
    expect(await new ContentTypeRepository(db).byAlias('contactElement')).toBeUndefined()
    const left = await db.query<{ id: number }>('SELECT id FROM node WHERE id IN (?, ?)', [
      folder,
      own,
    ])
    // An empty folder of the site's own with that name is not the forms'.
    expect(left.map(({ id }) => Number(id))).toEqual([own])
    const [retired] = await db.query<{ parent_id: number }>(
      'SELECT parent_id FROM node WHERE id = ?',
      [type],
    )
    expect(Number(retired?.parent_id)).toBe(-1)
  })

  test('a folder "Forms" that holds a type of the site’s stays', async () => {
    const db = await migratedDb()
    open.push(db)
    const { type, folder } = await typeOfForm(db)
    await node(db, 'Mine', ObjectTypes.DocumentType, folder)
    await undoFormsTablesDropped(db)
    await at(db, STATE_ENTRY_WORK)
    await madeFromForm(db, type)
    await migrate(db, cromboloPlan)
    const left = await db.query('SELECT text FROM node WHERE id = ?', [folder])
    expect(left).toEqual([{ text: 'Forms' }])
    await (await freshDb()).close()
  })

  test('its statements can be read before it runs', async () => {
    const db = await migratedDb()
    open.push(db)
    await undoFormsTablesDropped(db)
    await at(db, STATE_ENTRY_WORK)
    const [step] = await planUpgrade(db, cromboloPlan)
    expect(step).toMatchObject({ name: 'DropOldForms', kind: 'contract' })
    expect(step?.unplannable).toBeUndefined()
    expect(step?.statements?.join('\n')).toMatch(/form_handler_secret/)
    await migrate(db, cromboloPlan)
  })
})

describe('from the command line, on a site of 0.108.0 (story 765)', () => {
  const site = async (hold?: (db: Db) => Promise<unknown>): Promise<LocalSite> => {
    const local = localSite('old-forms')
    folders.push(local.dir)
    await withSiteDb(local, async (db) => {
      await installDatabase(db, local.config)
      if (hold) await hold(db)
      else await as108(db)
    })
    return local
  }

  for (const [what, hold] of HELD.slice(0, 3))
    test(`${what} is refused by crombolo upgrade before a backup, and named by the check`, async () => {
      let says: string[] = []
      const local = await site(async (db) => {
        says = await hold(db)
      })
      const before = await withSiteDb(local, whole)

      const upgrade = cli(local, ['upgrade', '--force', 'yes'])
      expect(upgrade.code).not.toBe(0)
      for (const words of says) expect(upgrade.out + upgrade.err).toContain(words)
      const check = cli(local, ['upgrade', 'check'])
      expect(check.code, check.err).toBe(21)
      for (const words of says) expect(check.out).toContain(words)
      const fix = cli(local, ['upgrade', 'check', '--fix'])
      expect(fix.code, fix.err).toBe(21)
      expect(fix.out).toContain('Nothing was changed, the database included')

      expect(await withSiteDb(local, whole)).toEqual(before)
      expect(existsSync(join(local.dir, 'backups'))).toBe(false)
    })

  test('with none of these is upgraded by one command, after its backup', async () => {
    const local = await site()
    const upgrade = cli(local, ['upgrade'])
    expect(upgrade.code, upgrade.out + upgrade.err).toBe(0)
    expect(upgrade.out).toContain('DropOldForms')
    expect(existsSync(join(local.dir, 'backups'))).toBe(true)
    await withSiteDb(local, gone)
  })

  test('a start that does not migrate still says an upgrade is waiting', async () => {
    const local = await site(HELD[1]?.[1])
    const config = loadConfig({ ...local.config, development: false })
    const refused = await bootstrapDatabase(config).then(
      async (boot) => boot.db.close(),
      (error) => error,
    )
    expect(String(refused)).toContain('DropOldForms')
  })
})
