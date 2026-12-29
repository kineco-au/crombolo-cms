/**
 * Framework migrations, hardened: the ledger, expand/contract linting, the
 * recorded plan, the newer-database refusal, production refusing to upgrade
 * at boot, and schema operations on the dialect seam. docs/10, "Schema migrations".
 */

import { Database } from 'bun:sqlite'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  cromboloPlan,
  type Db,
  expandsAhead,
  INITIAL_STATE,
  isMajorRelease,
  type Migration,
  MigrationPlan,
  mayShipContract,
  migrate,
  migrationCompatibility,
  pendingMigrations,
  planUpgrade,
  readLedger,
  readState,
  STATE_MEMBER_PROPERTY_TYPE,
  schemaOps,
  seedContent,
  stampFinalState,
  UpgradeStateError,
} from '@crombolo/data'
import {
  BackupRequiredError,
  backupBefore,
  extractTarball,
  listBackups,
  loadConfig,
  UpgradePendingError,
  VERSION,
} from '@crombolo/server'
import {
  declaredCompatibility,
  expectedCompatibility,
  UMBRELLA_MANIFEST,
  writeDeclaration,
} from '../scripts/release-compatibility.ts'
import {
  canConnect,
  dialectUnderTest,
  freshDb,
  resetPostgresSchema,
  undoMigrationsSinceContentEditing,
} from './support/db.ts'

const S1 = '{11111111-0000-4000-8000-000000000001}'
const S2 = '{11111111-0000-4000-8000-000000000002}'
const S3 = '{11111111-0000-4000-8000-000000000003}'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function db(): Promise<Db> {
  const d = await freshDb()
  open.push(d)
  return d
}

const expand = (over: Partial<Migration> = {}): Migration => ({
  from: INITIAL_STATE,
  to: S1,
  name: 'AddWidgets',
  kind: 'expand',
  release: '1.0.0',
  async up(d) {
    const t = d.dialect.types
    await d.exec(`CREATE TABLE widget (id ${t.identity}, name ${t.text})`)
  },
  ...over,
})

describe('migration plan lint', () => {
  test('a contract must name an expand from an earlier release', () => {
    const contract: Migration = {
      from: S1,
      to: S2,
      name: 'DropWidgets',
      kind: 'contract',
      release: '2.0.0',
      contracts: 'AddWidgets',
      up: async (d) => schemaOps(d).dropTable('widget'),
    }
    expect(() => new MigrationPlan([expand(), contract])).not.toThrow()
    expect(() => new MigrationPlan([expand(), { ...contract, contracts: undefined }])).toThrow(
      /must name the expand/,
    )
    expect(() => new MigrationPlan([expand(), { ...contract, release: '1.0.0' }])).toThrow(
      /earlier release/,
    )
    expect(() => new MigrationPlan([expand({ release: undefined }), contract])).toThrow(
      /declare a release/,
    )
    // It may remove what several added (story 765): each is asked the same.
    const more = expand({ from: S1, to: S2, name: 'AddMore', release: '1.1.0' })
    const both = { ...contract, from: S2, to: S3, contracts: ['AddWidgets', 'AddMore'] }
    expect(() => new MigrationPlan([expand(), more, both])).not.toThrow()
    expect(
      () => new MigrationPlan([expand(), more, { ...both, contracts: ['AddWidgets', 'Nothing'] }]),
    ).toThrow(/must name the expand/)
    expect(() => new MigrationPlan([expand(), { ...more, release: '2.0.0' }, both])).toThrow(
      /earlier release/,
    )
  })

  test('a contract only ships in a major release', () => {
    const contract: Migration = {
      from: S1,
      to: S2,
      name: 'DropWidgets',
      kind: 'contract',
      release: '2.0.0',
      contracts: 'AddWidgets',
      up: async (d) => schemaOps(d).dropTable('widget'),
    }
    for (const release of ['2.1.0', '2.0.1', '1.1.0'])
      expect(() => new MigrationPlan([expand(), { ...contract, release }])).toThrow(
        /only ship in a major release/,
      )
    // Before 1.0 breaking changes are allowed, so any release may contract.
    expect(
      () => new MigrationPlan([expand({ release: '0.3.0' }), { ...contract, release: '0.4.0' }]),
    ).not.toThrow()
    expect(mayShipContract('0.4.1')).toBe(true)
    expect(mayShipContract('1.1.0')).toBe(false)
    expect(mayShipContract('2.0.0')).toBe(true)
    expect(isMajorRelease('1.0.0')).toBe(true)
    expect(isMajorRelease('0.0.0')).toBe(false)
    expect(isMajorRelease('3.0.0-beta.1')).toBe(true)
    expect(isMajorRelease('3.1.0-beta.1')).toBe(false)
  })

  test('a release is breaking exactly when it ships a contract', () => {
    const plan = new MigrationPlan([
      expand(),
      {
        from: S1,
        to: S2,
        name: 'DropWidgets',
        kind: 'contract',
        release: '2.0.0',
        contracts: 'AddWidgets',
        up: async (d) => schemaOps(d).dropTable('widget'),
      },
    ])
    expect(migrationCompatibility(plan, '2.0.0')).toBe('breaking')
    expect(migrationCompatibility(plan, '1.0.0')).toBe('compatible')
    expect(migrationCompatibility(plan, '1.4.0')).toBe('compatible')
  })

  test('the umbrella declares what its migration plan makes it, so a platform can read it', async () => {
    // The declaration is published in the umbrella's package.json and read from
    // the registry before anything is installed: it must never drift from the plan.
    const manifest = await Bun.file(UMBRELLA_MANIFEST).json()
    expect(manifest.version).toBe(VERSION)
    expect(declaredCompatibility(manifest)).toBe(migrationCompatibility(cromboloPlan, VERSION))
    expect(expectedCompatibility(VERSION)).toBe(migrationCompatibility(cromboloPlan, VERSION))
  })

  test('the declaration is written into a manifest without disturbing it', () => {
    const bare = '{\n  "name": "crombolo",\n  "version": "1.0.0",\n  "license": "MIT"\n}\n'
    const written = writeDeclaration(bare, 'compatible')
    expect(JSON.parse(written)).toEqual({
      name: 'crombolo',
      version: '1.0.0',
      crombolo: { migrations: 'compatible' },
      license: 'MIT',
    })
    expect(JSON.parse(writeDeclaration(written, 'breaking')).crombolo).toEqual({
      migrations: 'breaking',
    })
    expect(declaredCompatibility({ name: 'x' })).toBeUndefined()
  })

  test('each shipped step has a release, and every contract one that may carry it', () => {
    for (const m of cromboloPlan.migrations) {
      expect(m.release).toBeDefined()
      if (m.kind === 'contract')
        expect([m.name, mayShipContract(m.release as string)]).toEqual([m.name, true])
    }
    // The first, in 0.26: the assistant's tables, gone with it (story 179).
    expect(cromboloPlan.migrations.filter((m) => m.kind === 'contract').map((m) => m.name)).toEqual(
      ['DropAssistantTables', 'ConvertDataTypeSettings', 'DropOldForms'],
    )
  })

  test('no step claims a release that does not exist yet', () => {
    // A migration declaring a release ahead of the version being built is a
    // number nobody can act on: it lands in the ledger as `release 0.9.0` of a
    // 0.3.0 install, and a later contract would compare against it wrongly. The
    // numbers drifted exactly this way before the repository was split.
    const ordinal = (version: string) =>
      version
        .split(/[.+-]/)
        .slice(0, 3)
        .map(Number)
        .reduce((a, part) => a * 1000 + part, 0)
    for (const m of cromboloPlan.migrations)
      expect([m.name, ordinal(m.release as string) <= ordinal(VERSION)]).toEqual([m.name, true])
  })
})

describe(`migrations (${dialectUnderTest})`, () => {
  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`cannot connect to ${dialectUnderTest}`)
  })

  test('every applied step is ledgered with its kind, states and release', async () => {
    const d = await db()
    const result = await migrate(d, cromboloPlan, { by: 'node-x' })
    expect(result.applied).toHaveLength(cromboloPlan.migrations.length)
    const ledger = await readLedger(d)
    expect(ledger.map((r) => [r.name, r.kind, r.appliedBy, r.note])).toEqual(
      cromboloPlan.migrations.map((m) => [m.name, m.kind, 'node-x', `release ${m.release}`]),
    )
    expect(ledger[0]?.fromState).toBe(INITIAL_STATE)
    expect(ledger.at(-1)?.toState).toBe(cromboloPlan.finalState)
    // A second run adds nothing to the ledger
    await migrate(d, cromboloPlan)
    expect(await readLedger(d)).toHaveLength(cromboloPlan.migrations.length)
  })

  test('the plan records the DDL of every pending step without running it', async () => {
    const d = await db()
    const steps = await planUpgrade(d, cromboloPlan)
    expect(steps.map((s) => s.name)).toEqual(cromboloPlan.migrations.map((m) => m.name))
    const unplanned = steps.filter((s) => !s.statements?.length || s.unplannable)
    // Reads every data type to decide what to write (story 630).
    expect(unplanned.map((s) => s.name)).toEqual([
      'ConvertDataTypeSettings',
      // Reads the workspaces' names to number a renamed one (story 642).
      'RenameWorkspacesCalledMain',
      // Reads which own workspaces hold changes, and their people's names (story 670).
      'NameOwnWorkspaces',
      // Reads whether a page's own request is still open, which stops the upgrade (story 692).
      'RemoveRequestsForOnePage',
      // Reads which pages a workspace only saved, to say what goes live now (story 793).
      'AddWorkspaceNowLive',
      // Reads the files items of a type that already varied hold (story 581).
      'AddMediaLanguages',
      // Reads the notes rejections have, to start their threads (story 849).
      'AddRejectionThreads',
      // Gives everyone there a handle (story 869).
      'AddUserHandles',
      // Reads which data types keep a number or a date as text (story 975).
      'KeepValuesAsTheyAre',
    ])
    expect(steps[2]?.statements?.some((sql) => /CREATE TABLE property_value/.test(sql))).toBe(true)
    // Nothing ran
    expect(await readState(d)).toBe(INITIAL_STATE)
    const tables = await d.query<{ n: number }>(
      dialectUnderTest === 'sqlite'
        ? "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'node'"
        : "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = 'node'",
    )
    expect(Number(tables[0]?.n)).toBe(0)

    // Once applied, the plan is empty
    await migrate(d, cromboloPlan)
    expect(await planUpgrade(d, cromboloPlan)).toEqual([])
  })

  test('a step that reads data is reported as unplannable, not guessed at', async () => {
    const d = await db()
    const reads: Migration = {
      from: S1,
      to: S2,
      name: 'Backfill',
      kind: 'expand',
      release: '1.1.0',
      async up(tx) {
        const rows = await tx.query('SELECT id FROM widget')
        for (const row of rows)
          await tx.exec('UPDATE widget SET name = ? WHERE id = ?', ['x', row.id])
      },
    }
    const steps = await planUpgrade(d, new MigrationPlan([expand(), reads]))
    expect(steps[0]?.statements).toHaveLength(1)
    expect(steps[1]?.statements).toBeUndefined()
    expect(steps[1]?.unplannable).toContain('reads data')
  })

  test('a database newer than the code is refused by name, not "stalled"', async () => {
    const d = await db()
    const newer = new MigrationPlan([
      expand(),
      expand({ from: S1, to: S2, name: 'Later', up: async () => {} }),
    ])
    await migrate(d, newer)
    const older = new MigrationPlan([expand()])
    await expect(pendingMigrations(d, older)).rejects.toBeInstanceOf(UpgradeStateError)
    await expect(migrate(d, older)).rejects.toThrow(/newer version/)
    // and a stamped install is simply current
    const d2 = await db()
    await stampFinalState(d2, older)
    expect(await pendingMigrations(d2, older)).toEqual([])
  })

  test('a database newer by expands alone is one the release before can run on; a contract is not', async () => {
    const older = new MigrationPlan([expand()])
    const later = (over: Partial<Migration> = {}) =>
      expand({
        from: S1,
        to: S2,
        name: 'AddGadgets',
        release: '1.1.0',
        up: async () => {},
        ...over,
      })
    const newest = new MigrationPlan([
      expand(),
      later(),
      later({ from: S2, to: S3, name: 'AddSprockets' }),
    ])

    const added = await db()
    await migrate(added, newest)
    expect(await expandsAhead(added, older)).toEqual(['AddGadgets', 'AddSprockets'])
    expect(await expandsAhead(added, newest)).toBeUndefined()

    const contracted = await db()
    await migrate(
      contracted,
      new MigrationPlan([
        expand(),
        later({
          name: 'DropWidgets',
          kind: 'contract',
          release: '2.0.0',
          contracts: 'AddWidgets',
          up: async (d) => schemaOps(d).dropTable('widget'),
        }),
      ]),
    )
    expect(await expandsAhead(contracted, older)).toBeUndefined()

    // A state the ledger does not link back to the code's is not vouched for.
    const stamped = await db()
    await stampFinalState(stamped, new MigrationPlan([expand(), later()]))
    expect(await expandsAhead(stamped, older)).toBeUndefined()
  })

  test('schema operations run on both dialects', async () => {
    const d = await db()
    await migrate(d, new MigrationPlan([expand()]))
    const ops = schemaOps(d)
    await ops.addColumn('widget', 'colour', `${d.dialect.types.varchar(20)}`)
    await ops.addIndex('ix_widget_colour', 'widget', ['colour'])
    await d.exec('INSERT INTO widget (name, colour) VALUES (?, ?)', ['w', 'red'])
    await ops.renameColumn('widget', 'colour', 'hue')
    await ops.dropIndex('ix_widget_colour', 'widget')
    expect((await d.query<{ hue: string }>('SELECT hue FROM widget'))[0]?.hue).toBe('red')
    await ops.dropColumn('widget', 'hue')
    await ops.renameTable('widget', 'gadget')
    expect((await d.query<{ name: string }>('SELECT name FROM gadget'))[0]?.name).toBe('w')
    await ops.dropTable('gadget')
  })

  test('a contract only runs after its expand, and is ledgered as a contract', async () => {
    const d = await db()
    const plan = new MigrationPlan([
      expand(),
      {
        from: S1,
        to: S2,
        name: 'AddWidgetColour',
        kind: 'expand',
        release: '1.1.0',
        up: (tx) => schemaOps(tx).addColumn('widget', 'colour', tx.dialect.types.text),
      },
      {
        from: S2,
        to: S3,
        name: 'DropWidgetColour',
        kind: 'contract',
        release: '2.0.0',
        contracts: 'AddWidgetColour',
        up: (tx) => schemaOps(tx).dropColumn('widget', 'colour'),
      },
    ])
    await migrate(d, plan)
    expect((await readLedger(d)).map((r) => r.kind)).toEqual(['expand', 'expand', 'contract'])
  })
})

describe('boot and backup rules', () => {
  test(`production refuses to boot with steps pending on an existing database, but installs a fresh one (${dialectUnderTest})`, async () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'upgrade-'))
    dirs.push(dir)
    const file = join(dir, 'site.sqlite')
    const { bootstrapDatabase } = await import('@crombolo/server')
    // Story 085: on both databases; Postgres's is emptied first, as a fresh install's is.
    if (dialectUnderTest === 'postgres') await resetPostgresSchema()
    const prod = loadConfig({
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: file } : { dialect: 'postgres' as const }),
      development: false,
      componentsDir: dir,
      schemaDir: join(dir, 'schema'),
      // Postgres takes a backup before it writes; a production boot on it names the command.
      ...(dialectUnderTest === 'postgres' ? { pgDump: 'true' } : {}),
    })

    // Fresh: installs
    const first = await bootstrapDatabase(prod)
    await first.db.close()

    // Newer code with one more step: production refuses; development applies
    const { connect } = await import('@crombolo/data')
    const at = () =>
      dialectUnderTest === 'sqlite'
        ? connect({ dialect: 'sqlite', file })
        : connect({ dialect: 'postgres' })
    const d = await at()
    await d.exec("UPDATE key_value SET value = ? WHERE key = 'Crombolo.Core.Upgrader.State'", [
      cromboloPlan.migrations.at(-2)?.to as string,
    ])
    await d.close()
    let failure: unknown
    try {
      const boot = await bootstrapDatabase(prod)
      await boot.db.close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(UpgradePendingError)
    expect((failure as Error).message).toContain(cromboloPlan.migrations.at(-1)?.name as string)

    // Wait — that state already has the tables; a real re-run of 003 would fail on them.
    // Point the state back at the final one so the development boot proves the branch only.
    const d2 = await at()
    await d2.exec("UPDATE key_value SET value = ? WHERE key = 'Crombolo.Core.Upgrader.State'", [
      cromboloPlan.finalState,
    ])
    await d2.close()
    const dev = await bootstrapDatabase({ ...prod, development: true })
    await dev.db.close()

    // A later release moved it on by an expand: this one boots on it, as rolling back needs.
    const added: Migration = {
      from: cromboloPlan.finalState,
      to: S1,
      name: 'AddGadgets',
      kind: 'expand',
      release: '99.0.0',
      up: async () => {},
    }
    const d3 = await at()
    await migrate(d3, new MigrationPlan([...cromboloPlan.migrations, added]))
    await d3.close()
    const { attachDatabase, siteStatus } = await import('@crombolo/server')
    await (await bootstrapDatabase(prod)).db.close()
    await (await attachDatabase(prod)).db.close()
    // So does a site with types of its own, whose files boot checks as well (story 601).
    const { bootSchema } = await import('@crombolo/server')
    mkdirSync(prod.schemaDir, { recursive: true })
    writeFileSync(
      join(prod.schemaDir, 'schema.ts'),
      "import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n",
    )
    const withTypes = await bootstrapDatabase(prod)
    const schema = await bootSchema(withTypes.db, prod)
    expect(schema.report?.action).toBe('applied')
    await withTypes.db.close()
    // The older release's `crombolo upgrade` still says the database is newer, rather than run.
    const d3again = await at()
    await expect(pendingMigrations(d3again, cromboloPlan)).rejects.toBeInstanceOf(UpgradeStateError)
    await d3again.close()
    if (dialectUnderTest === 'sqlite') {
      const report = await siteStatus(prod)
      expect(report.framework).toEqual({ pending: [], ahead: ['AddGadgets'] })
      expect(report.problems.join(' ')).not.toContain('migration')
    }

    // Then by a contract: refused, by name.
    const d4 = await at()
    await migrate(
      d4,
      new MigrationPlan([
        ...cromboloPlan.migrations,
        added,
        {
          from: S1,
          to: S2,
          name: 'DropGadgets',
          kind: 'contract',
          release: '100.0.0',
          contracts: 'AddGadgets',
          up: async () => {},
        },
      ]),
    )
    await d4.close()
    await expect(bootstrapDatabase(prod)).rejects.toBeInstanceOf(UpgradeStateError)
    await expect(attachDatabase(prod)).rejects.toBeInstanceOf(UpgradeStateError)

    // Stamped at a state no step in the ledger leads to: refused, by name.
    const stamped = await at()
    await stampFinalState(
      stamped,
      new MigrationPlan([
        ...cromboloPlan.migrations,
        { ...added, to: '{46800000-0000-4000-8000-000000000009}', name: 'AddUnledgered' },
      ]),
    )
    await stamped.close()
    await expect(bootstrapDatabase(prod)).rejects.toBeInstanceOf(UpgradeStateError)
    await expect(attachDatabase(prod)).rejects.toBeInstanceOf(UpgradeStateError)
  })

  test('a backup before a write goes to the backups folder; Postgres runs a dump command, a promise, or refuses with no tools', async () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'backup-'))
    dirs.push(dir)
    const file = join(dir, 'site.sqlite')
    new Database(file, { create: true }).close()
    const sqlite = loadConfig({ sqliteFile: file, dialect: 'sqlite', siteDir: dir })
    const copy = await backupBefore(sqlite, { reason: 'test' })
    expect(copy.kind).toBe('backup')
    expect(existsSync(copy.path as string)).toBe(true)
    expect((await listBackups(join(dir, 'backups'))).map((entry) => entry.note)).toEqual([
      'before test',
    ])

    const pg = loadConfig({ dialect: 'postgres', pgDump: undefined, siteDir: dir })
    // Neither pg_dump nor Docker to take one with: refused, saying what to install.
    const { PATH: path, CROMBOLO_POSTGRES_URL: url } = process.env
    process.env.PATH = join(dir, 'nothing-here')
    process.env.CROMBOLO_POSTGRES_URL = url ?? 'postgres://nobody@localhost/none'
    try {
      const refused = await backupBefore(pg, { reason: 'test' }).catch((error) => error)
      expect(refused).toBeInstanceOf(BackupRequiredError)
      expect((refused as Error).message).toContain('pg_dump')
    } finally {
      process.env.PATH = path
      if (url === undefined) delete process.env.CROMBOLO_POSTGRES_URL
    }
    expect((await backupBefore(pg, { reason: 'test', backupTaken: true })).kind).toBe('operator')
    const dumped = await backupBefore({ ...pg, pgDump: 'true' }, { reason: 'test' })
    expect(dumped.kind).toBe('pg-dump')
    await expect(backupBefore({ ...pg, pgDump: 'false' }, { reason: 'test' })).rejects.toThrow(
      /exited with 1/,
    )
  })

  test('a SQLite backup holds what is committed but not yet checkpointed from the write-ahead log', async () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'backup-'))
    dirs.push(dir)
    const file = join(dir, 'site.sqlite')
    const writer = new Database(file, { create: true })
    try {
      writer.exec('PRAGMA journal_mode = WAL')
      writer.exec('PRAGMA wal_autocheckpoint = 0')
      writer.exec('CREATE TABLE kept (value TEXT)')
      writer.run("INSERT INTO kept VALUES ('written')")
      expect(statSync(`${file}-wal`).size).toBeGreaterThan(0)
      const copy = await backupBefore(
        loadConfig({ sqliteFile: file, dialect: 'sqlite', siteDir: dir }),
        { reason: 'test' },
      )
      await extractTarball(copy.path as string, join(dir, 'unpacked'))
      const backup = new Database(join(dir, 'unpacked', 'database', 'site.sqlite'))
      try {
        expect(backup.query('SELECT value FROM kept').all()).toEqual([{ value: 'written' }])
      } finally {
        backup.close()
      }
    } finally {
      writer.close()
    }
  })
})

describe(`migration 009 (${dialectUnderTest})`, () => {
  test('corrects the rich text editor UI a database was seeded with, and leaves a customised one alone', async () => {
    const d = await db()
    await migrate(d, cromboloPlan)
    await seedContent(d)
    const RICHTEXT = 'ca90c950-0aff-4e72-b976-a30b1ac57dad'
    const read = async () =>
      (
        await d.query<{ editor_ui_alias: string; config: string }>(
          'SELECT editor_ui_alias, config FROM data_type WHERE node_id = (SELECT id FROM node WHERE unique_id = ?)',
          [RICHTEXT],
        )
      )[0]
    // A fresh seed is already right
    expect((await read())?.editor_ui_alias).toBe('Umb.PropertyEditorUi.Tiptap')

    const rewind = async () => {
      // Before migration 010, too
      await undoMigrationsSinceContentEditing(d)
      await d.exec("UPDATE key_value SET value = ? WHERE key = 'Crombolo.Core.Upgrader.State'", [
        STATE_MEMBER_PROPERTY_TYPE,
      ])
    }
    // Seeded by an older version: the guessed alias, no configuration
    await d.exec(
      "UPDATE data_type SET editor_ui_alias = 'Umb.PropertyEditorUi.RichText', config = '{}' WHERE node_id = (SELECT id FROM node WHERE unique_id = ?)",
      [RICHTEXT],
    )
    await rewind()
    await migrate(d, cromboloPlan)
    const fixed = await read()
    expect(fixed?.editor_ui_alias).toBe('Umb.PropertyEditorUi.Tiptap')
    expect(JSON.parse(fixed?.config ?? '{}').toolbar).toBeDefined()

    // A site that chose another UI keeps it
    await d.exec(
      "UPDATE data_type SET editor_ui_alias = 'My.Custom.Editor' WHERE node_id = (SELECT id FROM node WHERE unique_id = ?)",
      [RICHTEXT],
    )
    await rewind()
    await migrate(d, cromboloPlan)
    expect((await read())?.editor_ui_alias).toBe('My.Custom.Editor')
  })
})
