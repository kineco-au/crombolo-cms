/**
 * Story 630: data types move to Umbraco 19's settings with the upgrade, files written
 * before it are read as they are and rewritten by `upgrade definitions`, the upgrade lists
 * the block properties whose minimum changed meaning, and 18.2's client sees its own names.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  connect,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  dataTypeSettingsMigration,
  MIGRATION_STATE_KEY,
  updateSchemaStateHash,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory, saidOfText } from '@crombolo/schema'
import { bootstrapDatabase, syncSchemaDirectory } from '@crombolo/server'
import { applyWorkspaces, planWorkspaces } from '../packages/cli/src/support/upgrade-workspaces.ts'
import { dialectUnderTest, migratedDb, undoSearchQueueOutside } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dbs: Db[] = []
const open: Harness[] = []
const made: string[] = []
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.close().catch(() => {})
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const helper = (name: string, body: string) =>
  `import { dataType } from '@crombolo/crombolo/schema'\n\n// Kept as it is.\nexport const ${name} = dataType({\n${body}})\n`

/** A site's files as a release before this one wrote them. */
const OLD_FILES = {
  'components/data-types/rating.type.ts': helper(
    'rating',
    `  name: 'Rating',
  editor: 'Umbraco.Slider',
  editorUi: 'Umb.PropertyEditorUi.Slider',
  config: { enableRange: true, minVal: 0, maxVal: 5 },
`,
  ),
  'components/data-types/sections.type.ts': helper(
    'sections',
    `  name: 'Sections',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: { validationLimit: { min: 2 } },
`,
  ),
  'components/content-types/article.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { rating } from '../data-types/rating.type.ts'
import { sections } from '../data-types/sections.type.ts'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: {
    score: { type: rating, name: 'Score' },
    sections: { type: sections, name: 'Sections' },
    needed: { type: sections, name: 'Needed', mandatory: true },
  },
})
`,
}
const RATING = 'components/data-types/rating.type.ts'

function oldSite() {
  const local = localSite('data-type-settings')
  made.push(local.dir)
  writeFiles(local.dir, OLD_FILES)
  const load = () =>
    loadSchemaDirectory(join(local.dir, 'schema'), {
      componentsDir: join(local.dir, 'components'),
    })
  return { local, load, text: (path: string) => readFileSync(join(local.dir, path), 'utf8') }
}

/** The old site's database as the release before left it. */
async function oldDatabase() {
  const site = oldSite()
  const { db } = await bootstrapDatabase(site.local.config)
  try {
    await syncSchemaDirectory(db, site.local.config, { nodeId: 'test', revision: '0' })
    const asWritten = site.load().hashAsWritten as string
    await updateSchemaStateHash(db, (await currentSchemaState(db)).id, asWritten)
    const rating = await new DataTypeRepository(db).byAlias('rating')
    await db.q
      .updateTable('data_type')
      .set({
        editor_alias: 'Umbraco.Slider',
        editor_ui_alias: 'Umb.PropertyEditorUi.Slider',
        config: JSON.stringify({ enableRange: true, minVal: 0, maxVal: 5 }),
      })
      .where('alias', '=', rating?.alias as string)
      .execute()
    await undoSearchQueueOutside(db)
    await db.exec('DELETE FROM migration_history WHERE name = ?', [dataTypeSettingsMigration.name])
    await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
      dataTypeSettingsMigration.from,
      MIGRATION_STATE_KEY,
    ])
  } finally {
    await db.close()
  }
  return site
}

describe(`data types in the database (${dialectUnderTest})`, () => {
  test('are converted in Main and in a workspace, and once only', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const shared = new DataTypeRepository(db)
    const key = crypto.randomUUID()
    const type = {
      key,
      name: 'Photo',
      editorAlias: 'Umbraco.MediaPicker.Single',
      editorUiAlias: 'Umb.PropertyEditorUi.MediaPicker.Single',
      alias: null,
      dbType: 'Ntext',
      values: [{ alias: 'filter', value: 'Image' }],
      parentKey: null,
    }
    await shared.save(type)
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Spring',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    const own = shared.inWorkspace({ id: workspace.id, key: workspace.key })
    await own.save({ ...type, name: 'Photo here' })
    const rows = () =>
      db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .select(['d.editor_alias', 'd.editor_ui_alias', 'd.config', 'd.node_id'])
        .where('n.text', 'in', ['Photo', 'Photo here'])
        .execute()
    const before = await rows()
    expect(before).toHaveLength(2)
    await db.q
      .updateTable('data_type')
      .set({
        editor_alias: 'Umbraco.MediaPicker3',
        editor_ui_alias: 'Umb.PropertyEditorUi.MediaPicker',
        config: JSON.stringify({ filter: 'Image', multiple: false }),
      })
      .where(
        'node_id',
        'in',
        before.map((row) => row.node_id),
      )
      .execute()
    await dataTypeSettingsMigration.up(db)
    const after = await rows()
    for (const row of after) {
      expect([row.editor_alias, row.editor_ui_alias]).toEqual([
        'Umbraco.MediaPicker.Single',
        'Umb.PropertyEditorUi.MediaPicker.Single',
      ])
      expect(JSON.parse(String(row.config))).toEqual({ filter: 'Image' })
    }
    await dataTypeSettingsMigration.up(db)
    expect(await rows()).toEqual(after)
  })
})

describe('an open workspace with files from before', () => {
  test('is converted, keeping only its own change, and one already converted is left', async () => {
    const { local } = oldSite()
    const db = await migratedDb()
    dbs.push(db)
    const workspaces = new WorkspaceRepository(db)
    const files = new WorkspaceFileRepository(db)
    const openOne = async (name: string, texts: Record<string, string>) => {
      const workspace = await workspaces.open({ name, ownerKey: crypto.randomUUID(), quiet: true })
      await files.snapshot(workspace.id, new Map(Object.entries(texts)))
      return workspace.id
    }
    const schema = { 'schema/schema.ts': SCHEMA_TS }
    const old = await openOne('Old', { ...schema, ...OLD_FILES })
    await files.write(old, RATING, OLD_FILES[RATING].replace('maxVal: 5', 'maxVal: 9'))
    await openOne('Current', schema)

    const planned = await planWorkspaces(db, {
      siteDir: local.dir,
      pages: { read: false, templates: [] },
      which: 'left behind',
    })
    expect(planned.refused).toEqual([])
    expect(planned.conversions.map((c) => [c.name, c.changed])).toEqual([['Old', 1]])
    await applyWorkspaces(db, planned, [])
    const changes = await files.changes(old)
    expect(changes.map((c) => c.path)).toEqual([RATING])
    expect(changes[0]?.base).toContain('max: 5')
    expect(changes[0]?.now).toContain('max: 9')
    expect(changes[0]?.now).toContain('Umbraco.Slider.Range')
  }, 60_000)
})

describe('the Management API', () => {
  test('takes the format before, and answers as Umbraco 19 does', async () => {
    const h = await signedInServer({ eachPublished: true })
    open.push(h)
    const id = crypto.randomUUID()
    const sent = {
      id,
      name: 'Stars',
      editorAlias: 'Umbraco.Slider',
      editorUiAlias: 'Umb.PropertyEditorUi.Slider',
      values: [
        { alias: 'enableRange', value: true },
        { alias: 'minVal', value: 1 },
        { alias: 'maxVal', value: 5 },
      ],
      parent: null,
    }
    expect((await h.post(`${V1}/data-type`, sent)).status).toBe(201)
    const stored = async () => {
      const model = await new DataTypeRepository(h.server.db).byKey(id)
      return [model?.editorAlias, model?.editorUiAlias, model?.values]
    }
    const now = [
      'Umbraco.Slider.Range',
      'Umb.PropertyEditorUi.Slider.Range',
      [{ alias: 'validationRange', value: { min: 1, max: 5 } }],
    ]
    expect(await stored()).toEqual(now)

    const read = await h.json<Omit<typeof sent, 'values'> & { values: unknown }>(
      `${V1}/data-type/${id}`,
    )
    expect([read.editorAlias, read.editorUiAlias, read.values]).toEqual(now)
    expect((await h.put(`${V1}/data-type/${id}`, read)).status).toBe(200)
    expect(await stored()).toEqual(now)

    const items = await h.json<Array<{ editorUiAlias: string }>>(`${V1}/item/data-type?id=${id}`)
    expect(items[0]?.editorUiAlias).toBe('Umb.PropertyEditorUi.Slider.Range')
  })
})

describe('type files written before', () => {
  test('are read converted, and their old hash is known', () => {
    const { load } = oldSite()
    const loaded = load()
    expect(loaded.problems).toEqual([])
    expect(loaded.set.dataTypes.find((d) => d.alias === 'rating')).toMatchObject({
      editor: 'Umbraco.Slider.Range',
      editorUi: 'Umb.PropertyEditorUi.Slider.Range',
      config: { validationRange: { min: 0, max: 5 } },
    })
    expect(loaded.hashAsWritten).toBeDefined()
    expect(loaded.hashAsWritten).not.toBe(hashSchemaSet(loaded.set))
  })

  test('say the same as the converted ones, so a change reports nothing', () => {
    const said = (editor: string, config: string) =>
      saidOfText(
        RATING,
        helper('rating', `  name: 'Rating',\n  editor: '${editor}',\n  config: ${config},\n`),
      )
    expect(said('Umbraco.Slider', '{ enableRange: true, maxVal: 5 }')).toEqual(
      said('Umbraco.Slider.Range', '{ validationRange: { max: 5 } }'),
    )
  })

  test('`upgrade definitions` rewrites them in place, and only once', () => {
    const { local, load, text } = oldSite()
    const was = load().hashAsWritten
    const dry = cli(local, ['upgrade', 'definitions', '--dry-run', '-o', 'json'])
    expect(dry.code, dry.err).toBe(0)
    expect(JSON.parse(dry.out)).toMatchObject({ written: false, report: { settings: 1 } })
    expect(text(RATING)).toBe(OLD_FILES[RATING])

    const run = cli(local, ['upgrade', 'definitions'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(run.out).toContain('1 data type(s) written with the settings Umbraco 19 has')
    expect(text(RATING)).toContain("editor: 'Umbraco.Slider.Range'")
    expect(text(RATING)).toContain('validationRange')
    expect(text(RATING)).toContain('// Kept as it is.')
    expect(text(RATING)).not.toContain('enableRange')
    const after = load()
    expect(after.hashAsWritten).toBeUndefined()
    expect(after.set.upgradedFrom).toEqual({ hash: was as string, to: hashSchemaSet(after.set) })

    expect(cli(local, ['upgrade', 'definitions']).out).toContain('Nothing to convert')
  }, 60_000)
})

describe('the upgrade of a site from before', () => {
  test('lists the block minimums, converts the data types and changes nothing else', async () => {
    const { local } = await oldDatabase()
    const check = cli(local, ['upgrade', 'check', '-o', 'json'])
    const findings = (
      JSON.parse(check.out) as { findings: Array<{ code: string; message: string }> }
    ).findings.filter((f) => f.code === 'block-minimum')
    expect(findings).toHaveLength(1)
    expect(findings[0]?.message).toContain('article.sections')

    const run = cli(local, ['upgrade', '--backup-taken', '-o', 'json'])
    expect(run.code, run.out + run.err).toBe(0)
    const result = JSON.parse(run.out) as {
      frameworkApplied: string[]
      blockMinimums: string[]
      schema: { action: string }
    }
    expect(result.frameworkApplied).toEqual([
      dataTypeSettingsMigration.name,
      'AddSearchQueueOutside',
      'AddSearchSynonyms',
      'AddGroupSharedFieldsAndBlueprints',
      'GiveLibraryGroupsTheirLibrary',
      'AddTranslationService',
      'RenameWorkspacesCalledMain',
      'AddAgentSignIn',
      'AddRemoteTrustRuleGroups',
      'RenameAreasAndPermissions',
      'AddWorkspaceRequests',
      'AddWorkspaceMarks',
      'AddMergedComments',
      'AddWorkspaceHandovers',
      'TakeWorkflowsOutOfWorkspaces',
      'AddApprovalNotices',
      'NameOwnWorkspaces',
      'AddRolledBackTo',
      'AddAnalyticsFigures',
      'AddMergeChoices',
      'KeepWebhooksInTheDatabase',
      'RemoveRequestsForOnePage',
      'GiveWorkspacesMainsActions',
      'AddJobPlaces',
      'AddScratchRecords',
      'AddScratchRecordPeople',
      'AddLinkedWorkspaces',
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
    expect(result.blockMinimums).toHaveLength(1)
    expect(result.blockMinimums[0]).toContain('asks for at least 2')
    expect(result.schema.action).toBe('skipped-same')

    const db = await connect({ dialect: 'sqlite', file: local.config.sqliteFile })
    try {
      const rating = await new DataTypeRepository(db).byAlias('rating')
      expect(rating?.editorAlias).toBe('Umbraco.Slider.Range')
      const article = await new ContentTypeRepository(db).byAlias('article')
      expect(article).toBeDefined()
      const set = loadSchemaDirectory(local.config.schemaDir, {
        componentsDir: local.config.componentsDir,
      }).set
      expect((await currentSchemaState(db)).hash).toBe(hashSchemaSet(set))
    } finally {
      await db.close()
    }
  }, 90_000)
})
