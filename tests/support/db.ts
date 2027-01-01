/** Test harness for running the same suite against both dialects. */
import { Database } from 'bun:sqlite'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AREAS_RENAMED_IN_140,
  CHANGE_RUN_COLUMNS,
  connect,
  cromboloPlan,
  type Db,
  DEFAULT_LOG_SEARCHES,
  type DialectName,
  LogSearchRepository,
  MIGRATION_STATE_KEY,
  migrate,
  nodeKeyDefinition,
  pendingMigrations,
  resolveDialectName,
  SITE_FILE_TABLES,
  VERBS_RENAMED_IN_140,
  WORKSPACE_COLUMNS,
  WORKSPACE_MERGE_COLUMNS,
  WORKSPACE_SCHEMA_COLUMNS,
  WORKSPACE_SCHEMA_TABLES,
  WORKSPACE_TABLES,
} from '@crombolo/data'

// Tests build their throwaway sites with `mkdtemp` under `output/`, which does not
// create parents. Every such test reaches this module, directly or through
// harness.ts, and an import is evaluated before the importer's body — so this is
// the one place that cannot be skipped by a test that needs the directory.
mkdirSync(join(process.cwd(), 'output'), { recursive: true })

export const dialectUnderTest: DialectName = resolveDialectName()

let postgresReachable: boolean | undefined

/**
 * Makes sure the test database has a `public` schema, using a connection of its
 * own rather than `connect()`.
 *
 * A run interrupted between the drop and the create in `resetPostgresSchema`
 * leaves the database with no schemas at all — and `connect()` issues
 * `CREATE EXTENSION IF NOT EXISTS citext` on every Postgres connection, which
 * needs a schema on the search_path to put it in. So every later run fails at
 * *connect*, before reaching the code that would recreate the schema, with 240-odd
 * "no schema has been selected to create in" errors and no way out but psql.
 * Repairing it here costs one statement and makes a Ctrl-C survivable.
 */
async function ensurePublicSchema(): Promise<void> {
  const url = Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL
  if (!url) return
  const { SQL } = await import('bun')
  const sql = new SQL({ url, max: 1 })
  try {
    await sql.unsafe('CREATE SCHEMA IF NOT EXISTS public')
  } finally {
    await sql.close()
  }
}

export async function canConnect(): Promise<boolean> {
  if (dialectUnderTest === 'sqlite') return true
  if (postgresReachable !== undefined) return postgresReachable
  try {
    const db = await connect()
    await db.query('SELECT 1')
    await db.close()
    postgresReachable = true
  } catch {
    postgresReachable = false
  }
  return postgresReachable
}

/**
 * A fresh, empty database for one test.
 *
 * SQLite gets its own in-memory database. Postgres resets the `public` schema
 * instead of creating a per-test one: `SET search_path` is per-connection and
 * Bun's SQL client pools connections, so a search_path set on one connection
 * does not apply to the next query. Resetting the schema is pooling-safe.
 * The cost is that files within one run go one at a time; separate runs each
 * have a database of their own (`isolate.ts`).
 *
 * The schema is ensured before connecting and the extension is qualified, both so
 * that a run interrupted mid-reset recovers by itself; see `ensurePublicSchema`.
 */
export async function freshDb(): Promise<Db> {
  if (dialectUnderTest === 'sqlite') return connect({ dialect: 'sqlite', file: ':memory:' })
  await ensurePublicSchema()
  const db = await connect({ dialect: 'postgres' })
  await dropOwners(db)
  await db.exec('DROP SCHEMA IF EXISTS public CASCADE')
  await db.exec('CREATE SCHEMA public')
  await db.exec('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public')
  return db
}

let migratedImage: Promise<Uint8Array> | undefined

/** A migrated, otherwise empty SQLite database, made once for each test process. */
function migratedSqliteImage(): Promise<Uint8Array> {
  migratedImage ??= (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-migrated-'))
    const file = join(dir, 'site.sqlite')
    try {
      const db = await connect({ dialect: 'sqlite', file })
      await migrate(db, cromboloPlan)
      await db.close()
      const sqlite = new Database(file)
      // An image in WAL mode cannot be opened in memory.
      sqlite.exec('PRAGMA journal_mode = DELETE')
      const image = sqlite.serialize()
      sqlite.close()
      return image
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })()
  return migratedImage
}

/** An in-memory SQLite database already migrated: a copy of one made once (docs/testing.md). */
export async function migratedSqlite(): Promise<Db> {
  return connect({ dialect: 'sqlite', file: ':memory:', image: await migratedSqliteImage() })
}

/**
 * A connected database with every framework migration applied and nothing in
 * it: what a test that only needs a clean, current schema asks for.
 *
 * On Postgres it empties the run's already-migrated schema (the same fast path
 * a server boot takes, `resetPostgresSchema`) rather than dropping it. Dropping
 * it costs a full migration here, and another one at the next server boot.
 * `freshDb` stays for a test that needs the schema empty: one about migrations
 * themselves.
 */
export async function migratedDb(): Promise<Db> {
  if (dialectUnderTest === 'sqlite') return migratedSqlite()
  await resetPostgresSchema()
  const db = await connect({ dialect: 'postgres' })
  // Nothing to do when the reset kept the schema; the full plan when it rebuilt.
  await migrate(db, cromboloPlan)
  return db
}

/** Undoes migration 101: a key unique across the site again (story 436). */
export async function undoKeysPerWorkspace(db: Db): Promise<void> {
  for (const index of ['ux_node_key_shared', 'ux_node_key_workspace', 'ix_node_unique_id'])
    await db.exec(`DROP INDEX IF EXISTS ${index}`)
  if (db.dialect.name === 'postgres')
    await db.exec('ALTER TABLE node ADD CONSTRAINT node_unique_id_key UNIQUE (unique_id)')
  else {
    const rebuild = () =>
      db.transaction(
        (tx) => tx.rebuildTable?.('node', nodeKeyDefinition(true)) ?? Promise.resolve(),
      )
    await (db.withoutForeignKeys ? db.withoutForeignKeys(rebuild) : rebuild())
  }
  await db.exec("DELETE FROM migration_history WHERE name = 'KeysPerWorkspace'")
}

/** Undoes migration 050, media permissions: its index before its columns, then its tables. */
export async function undoMediaAccess(db: Db): Promise<void> {
  await undoMediaMemberUploads(db)
  await undoMediaPagingIndexes(db)
  await db.exec('DROP INDEX IF EXISTS ix_content_file_url')
  for (const column of ['file_url', 'creator_member_key', 'read_policy', 'write_policy'])
    await db.exec(`ALTER TABLE content DROP COLUMN ${column}`)
  await db.exec('DROP TABLE IF EXISTS node_file')
  await db.exec('DROP TABLE IF EXISTS media_access_rule')
  await db.exec('DROP TABLE IF EXISTS media_access')
}

/** The statements that undo 117 on SQLite; Postgres renames the key's constraint as well. */
export const FORM_HANDLER_NAMES_UNDO = [
  'DROP INDEX ix_form_handler_run_due',
  'DROP INDEX ix_form_handler_run_form',
  'ALTER TABLE form_handler_run RENAME TO form_workflow_run',
  'ALTER TABLE form_workflow_run RENAME COLUMN handler_name TO workflow_name',
  'ALTER TABLE form_workflow_run RENAME COLUMN handler_type TO workflow_type',
  'CREATE INDEX ix_form_workflow_run_due ON form_workflow_run (state, run_after)',
  'CREATE INDEX ix_form_workflow_run_form ON form_workflow_run (form_key)',
  'ALTER TABLE form_handler_secret RENAME TO form_workflow_secret',
  'ALTER TABLE form_workflow_secret RENAME COLUMN handler_key TO workflow_key',
]

/** The statements that undo 118 on SQLite: a page's stored template and a type's list come back. */
export const PAGE_TEMPLATES_DROPPED_UNDO = [
  `CREATE TABLE content_type_template (
     content_type_node_id INTEGER NOT NULL REFERENCES content_type (node_id),
     template_node_id INTEGER NOT NULL REFERENCES template (node_id),
     is_default INTEGER NOT NULL,
     PRIMARY KEY (content_type_node_id, template_node_id)
   )`,
  'ALTER TABLE document_version ADD COLUMN template_id INTEGER REFERENCES template (node_id)',
]

/** The columns 136 (story 600) adds to a translation job. */
export const TRANSLATION_SERVICE_COLUMNS = [
  'service',
  'service_id',
  'waiting',
  'tries',
  'next_try_at',
  'failing_since',
  'stopped_at',
  'shared_with',
  'returned_at',
]

/** The statements that put the names of before 140 (story 663) back, for a rewind. */
export const AREA_NAMES_REWIND: readonly string[] = [
  ...AREAS_RENAMED_IN_140.map(
    ([before, after]) =>
      `UPDATE user_group_section SET app_alias = '${before}' WHERE app_alias = '${after}'`,
  ),
  ...VERBS_RENAMED_IN_140.flatMap(([before, after]) => [
    `UPDATE user_group_permission SET permission = '${before}' WHERE permission = '${after}'`,
    `UPDATE user_group_granular_permission SET permission = '${before}' WHERE permission = '${after}'`,
    `UPDATE remote_trust_rule SET permissions = REPLACE(permissions, '"${after}"', '"${before}"')`,
  ]),
  "DELETE FROM migration_history WHERE name = 'RenameAreasAndPermissions'",
]

/**
 * The statements that undo 141 (story 664), for a rewind: a workspace's requests go. A
 * request's page stays optional, which 141 run again leaves as it is.
 */
export const WORKSPACE_REQUESTS_REWIND: readonly string[] = [
  'DROP INDEX IF EXISTS ix_approval_request_workspace',
  'ALTER TABLE approval_request DROP COLUMN workspace_request_id',
  'ALTER TABLE content_transfer_run DROP COLUMN approvals',
  'DROP TABLE IF EXISTS workspace_request',
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceRequests'",
]

/** The statements that undo 142 (story 666): each item's mark goes. */
export const WORKSPACE_MARKS_REWIND: readonly string[] = [
  'DROP INDEX IF EXISTS ux_workspace_mark_item',
  'DROP TABLE IF EXISTS workspace_mark',
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceMarks'",
]

/** The statements that undo 143 (story 675): a merged workspace's threads name no change. */
export const MERGED_COMMENTS_REWIND: readonly string[] = [
  'DROP INDEX IF EXISTS ix_page_comment_thread_change',
  'ALTER TABLE page_comment_thread DROP COLUMN change_id',
  "DELETE FROM migration_history WHERE name = 'AddMergedComments'",
]

/** The statements that undo 144 (story 682): no workspace was handed over. */
export const WORKSPACE_HANDOVERS_REWIND: readonly string[] = [
  'DROP INDEX IF EXISTS ix_workspace_handover_to',
  'DROP TABLE IF EXISTS workspace_handover',
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceHandovers'",
]

/**
 * The statements that undo 145 (story 674): the step is forgotten. The workflow copies it
 * took out of open workspaces are not put back; a workspace holds none since.
 */
export const WORKFLOWS_IN_MAIN_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'TakeWorkflowsOutOfWorkspaces'",
]

/** The statements that undo 146 (story 672): nobody was told of a publish without approval. */
export const APPROVAL_NOTICES_REWIND: readonly string[] = [
  'DROP INDEX IF EXISTS ix_approval_notice_to',
  'DROP TABLE IF EXISTS approval_notice',
  "DELETE FROM migration_history WHERE name = 'AddApprovalNotices'",
]

/**
 * The statements that undo 147 (story 670): the step is forgotten. The workspaces it named stay
 * named, and the empty ones it removed are not put back.
 */
export const OWN_WORKSPACES_NAMED_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'NameOwnWorkspaces'",
]

/** The statements that undo 148 (story 691): no rollback says when it rolled back to. */
export const ROLLED_BACK_TO_REWIND: readonly string[] = [
  'ALTER TABLE content_version DROP COLUMN rolled_back_to',
  "DELETE FROM migration_history WHERE name = 'AddRolledBackTo'",
]

/** The statements that undo 149 (story 602): the analytics tool's kept figures go. */
export const ANALYTICS_FIGURES_REWIND: readonly string[] = [
  'DROP TABLE IF EXISTS analytics_figure',
  "DELETE FROM migration_history WHERE name = 'AddAnalyticsFigures'",
]

/** The statements that undo 150 (story 696): no merge records an extension's choices. */
export const MERGE_CHOICES_REWIND: readonly string[] = [
  'ALTER TABLE content_transfer_run DROP COLUMN choices',
  'ALTER TABLE workspace_request DROP COLUMN choices',
  "DELETE FROM migration_history WHERE name = 'AddMergeChoices'",
]

/** The statements that undo 151 (story 708): a webhook's payload and env headers go back in its files. */
export const WEBHOOKS_IN_DATABASE_REWIND: readonly string[] = [
  'ALTER TABLE webhook DROP COLUMN payload',
  'ALTER TABLE webhook DROP COLUMN header_references',
  "DELETE FROM key_value WHERE key = 'Crombolo.Webhooks.FilesToMove'",
  "DELETE FROM migration_history WHERE name = 'KeepWebhooksInTheDatabase'",
]

/** The statement that undoes 152 (story 692): the requests it deleted stay gone. */
export const PAGE_REQUESTS_REMOVED_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'RemoveRequestsForOnePage'",
]

/** The statement that undoes 153 (story 722): the actions it gave workspaces stay theirs. */
export const WORKSPACE_ACTIONS_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'GiveWorkspacesMainsActions'",
]

/** The statements that undo 154 (story 725): no job says where it was queued from. */
export const JOB_PLACES_REWIND: readonly string[] = [
  'ALTER TABLE job DROP COLUMN preview',
  'ALTER TABLE job DROP COLUMN workspace',
  "DELETE FROM migration_history WHERE name = 'AddJobPlaces'",
]

/** The statements that undo 155 (story 726): no visit keeps a scratch store. */
export const SCRATCH_RECORDS_REWIND: readonly string[] = [
  'DROP TABLE IF EXISTS scratch_record',
  "DELETE FROM migration_history WHERE name = 'AddScratchRecords'",
]

/** The statements that undo 156 (story 734): no scratch record says whose it is. */
export const SCRATCH_RECORD_PEOPLE_REWIND: readonly string[] = [
  'ALTER TABLE scratch_record DROP COLUMN person',
  "DELETE FROM migration_history WHERE name = 'AddScratchRecordPeople'",
]

/** The statements that undo 157 (story 730): no workspace is linked to another site's. */
export const LINKED_WORKSPACES_REWIND: readonly string[] = [
  'DROP TABLE IF EXISTS linked_workspace',
  "DELETE FROM migration_history WHERE name = 'AddLinkedWorkspaces'",
]

/** The statements that undo 158 (story 740): no type is a form's. */
export const FORM_TYPES_REWIND: readonly string[] = [
  'ALTER TABLE property_type DROP COLUMN form_field',
  'ALTER TABLE content_type DROP COLUMN form_type',
  "DELETE FROM migration_history WHERE name = 'AddFormTypes'",
]

/** The statements that undo 159 (story 744): no stored answer is marked. */
export const ENTRY_ANSWERS_MARKED_REWIND: readonly string[] = [
  'ALTER TABLE form_entry_value DROP COLUMN sensitive',
  "DELETE FROM migration_history WHERE name = 'MarkSensitiveAnswers'",
]

/** The statements that undo 160 (story 752): what it deleted stays gone; run again, it deletes none. */
export const HANDLER_RUNS_EMPTIED_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'EmptyFormHandlerRuns'",
]

/** The statements that undo 161 (story 764): no job says which entries it was queued for. */
export const ENTRY_WORK_REWIND: readonly string[] = [
  'DROP TABLE IF EXISTS entry_work',
  'DROP INDEX IF EXISTS ix_job_work',
  'ALTER TABLE job DROP COLUMN work',
  "DELETE FROM migration_history WHERE name = 'AddEntryWork'",
]

/** The statements that undo 162 (story 765): what the forms of before left is made again, empty. */
export const oldFormsRewind = (timestamp: string): readonly string[] => [
  `CREATE TABLE form_handler_run (
     id VARCHAR(64) NOT NULL,
     form_key VARCHAR(64) NOT NULL,
     form_alias VARCHAR(255) NOT NULL,
     handler_name VARCHAR(255) NOT NULL,
     handler_type VARCHAR(32) NOT NULL,
     run_on VARCHAR(16) NOT NULL,
     entry_id VARCHAR(64),
     payload TEXT NOT NULL,
     state VARCHAR(16) NOT NULL,
     attempts INTEGER NOT NULL,
     last_error TEXT,
     run_after ${timestamp} NOT NULL,
     create_date ${timestamp} NOT NULL,
     update_date ${timestamp} NOT NULL,
     PRIMARY KEY (id)
   )`,
  'CREATE INDEX ix_form_handler_run_due ON form_handler_run (state, run_after)',
  'CREATE INDEX ix_form_handler_run_form ON form_handler_run (form_key)',
  `CREATE TABLE form_handler_secret (
     form_key VARCHAR(64) NOT NULL,
     handler_key VARCHAR(64) NOT NULL,
     header VARCHAR(255) NOT NULL,
     sealed TEXT NOT NULL,
     url TEXT NOT NULL,
     set_by VARCHAR(255),
     set_at ${timestamp} NOT NULL,
     CONSTRAINT form_handler_secret_pk PRIMARY KEY (form_key, handler_key, header)
   )`,
  'ALTER TABLE content_type ADD COLUMN form_key TEXT',
  "DELETE FROM migration_history WHERE name = 'DropOldForms'",
]

/** The statements that undo 163 on SQLite and Postgres (story 787). */
export const WORKSPACE_HOLDS_REWIND: readonly string[] = [
  'ALTER TABLE approval_notice DROP COLUMN kind',
  'ALTER TABLE workspace_request DROP COLUMN passed_at',
  'ALTER TABLE workspace_request DROP COLUMN approved_at',
  'ALTER TABLE workspace_request DROP COLUMN held_by',
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceHolds'",
]

/** The statements that undo 166 on SQLite and Postgres (story 788). */
export const WORKSPACE_GO_LIVE_REWIND: readonly string[] = [
  "DELETE FROM approval_request WHERE workflow_key = 'crombolo:timed'",
  'DELETE FROM workspace_request WHERE stands_in IS NOT NULL',
  'ALTER TABLE approval_notice DROP COLUMN go_live_at',
  'ALTER TABLE workspace_request DROP COLUMN stands_in',
  'ALTER TABLE workspace_request DROP COLUMN approved_holds',
  ...[
    'claimed_at',
    'claim',
    'checked_at',
    'trial',
    'told',
    'reason',
    'accepted',
    'holds',
    'token',
    'set_at',
    'by',
    'state',
    'at',
  ].map((column) => `ALTER TABLE workspace DROP COLUMN go_live_${column}`),
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceGoLive'",
]

/** The statements that undo 176 on SQLite and Postgres (story 849): comments on pages alone. */
export const REJECTION_THREADS_REWIND: readonly string[] = [
  'DROP INDEX ux_page_comment_thread_item',
  'DELETE FROM page_comment_thread WHERE node_id = 0',
  ...['item_kind', 'item_key', 'item_name'].map(
    (column) => `ALTER TABLE page_comment_thread DROP COLUMN ${column}`,
  ),
  'ALTER TABLE workspace_mark DROP COLUMN comment_id',
  "DELETE FROM migration_history WHERE name = 'AddRejectionThreads'",
]

/** The statements that undo 189 on SQLite and Postgres (story 1257): a change's job isn't there. */
export const CHANGE_JOBS_REWIND: readonly string[] = [
  'DROP INDEX ux_remote_job_request',
  ...['made', 'marked_at', 'beat_seconds', 'request', 'request_key', 'answer'].map(
    (column) => `ALTER TABLE remote_job DROP COLUMN ${column}`,
  ),
  "DELETE FROM migration_history WHERE name = 'AddChangeJobs'",
]

/** The statements that undo 190 on SQLite and Postgres (story 1272): no place is kept once Main deletes it. */
export const KEPT_PLACES_REWIND: readonly string[] = [
  'ALTER TABLE workspace_pending DROP COLUMN target_keys',
  "DELETE FROM migration_history WHERE name = 'AddKeptPlaces'",
]

/** The statements that undo 188, and 189 and 190 after it, on SQLite and Postgres (story 1221): no public file is held. */
export const PUBLIC_BLOBS_REWIND: readonly string[] = [
  ...KEPT_PLACES_REWIND,
  ...CHANGE_JOBS_REWIND,
  'DROP TABLE IF EXISTS public_blob',
  "DELETE FROM migration_history WHERE name = 'AddPublicBlobs'",
]

/** The statements that undo 187, and 188 after it, on SQLite and Postgres (story 1220): no server says its folder. */
export const SERVER_PLACE_REWIND: readonly string[] = [
  ...PUBLIC_BLOBS_REWIND,
  'ALTER TABLE server DROP COLUMN place',
  "DELETE FROM migration_history WHERE name = 'AddServerPlace'",
]

/** The statements that undo 186, and 187 after it, on SQLite and Postgres (story 1097): no work is noted. */
export const UNFINISHED_WORK_REWIND: readonly string[] = [
  ...SERVER_PLACE_REWIND,
  'DROP TABLE IF EXISTS unfinished_work',
  "DELETE FROM migration_history WHERE name = 'AddUnfinishedWork'",
]

/** The statements that undo 185, and 186 after it, on SQLite and Postgres (story 1138): nobody asks for a publish. */
export const PUBLISH_REQUESTS_REWIND: readonly string[] = [
  ...UNFINISHED_WORK_REWIND,
  'DROP TABLE IF EXISTS publish_request_choice',
  'ALTER TABLE workspace_request DROP COLUMN asks',
  'ALTER TABLE workspace_request DROP COLUMN told',
  "DELETE FROM migration_history WHERE name = 'AddPublishRequests'",
]

/** The statements that undo 184, and 185 after it, on SQLite and Postgres (story 1121). */
export const MOVED_FROM_MAIN_REWIND: readonly string[] = [
  ...PUBLISH_REQUESTS_REWIND,
  'ALTER TABLE workspace DROP COLUMN moved_from_main',
  "DELETE FROM migration_history WHERE name = 'AddMovedFromMain'",
]

/** The statements that undo 183, and 184 after it, on SQLite and Postgres (story 1117): nothing published comes down at a time. */
export const WORKSPACE_UNTIL_REWIND: readonly string[] = [
  ...MOVED_FROM_MAIN_REWIND,
  ...['at', 'by', 'with', 'pages', 'made', 'of'].map(
    (column) => `ALTER TABLE workspace DROP COLUMN until_${column}`,
  ),
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceUntil'",
]

/** The statements that undo 182, and 183 after it, on SQLite and Postgres (story 1148): no workspace is only a change. */
export const CHANGES_ONLY_REWIND: readonly string[] = [
  ...WORKSPACE_UNTIL_REWIND,
  'ALTER TABLE workspace DROP COLUMN change_only',
  "DELETE FROM migration_history WHERE name = 'AddChangesOnly'",
]

/** The statements that undo 181, and 182 after it, on SQLite and Postgres (story 975): what it converted stays so. */
export const VALUES_AS_THEY_ARE_REWIND: readonly string[] = [
  ...CHANGES_ONLY_REWIND,
  "DELETE FROM migration_history WHERE name = 'KeepValuesAsTheyAre'",
]

/** The statements that undo 180, and 181 after it, on SQLite and Postgres (story 936). */
export const COMPOSITION_ORDER_REWIND: readonly string[] = [
  ...VALUES_AS_THEY_ARE_REWIND,
  'ALTER TABLE content_type_composition DROP COLUMN sort_order',
  "DELETE FROM migration_history WHERE name = 'AddCompositionOrder'",
]

/** The statements that undo 179, and 180 after it, on SQLite and Postgres (story 930). */
export const FOLDERS_IN_BIN_REWIND: readonly string[] = [
  ...COMPOSITION_ORDER_REWIND,
  'ALTER TABLE node DROP COLUMN original_parent_id',
  'ALTER TABLE node DROP COLUMN trashed_date',
  "DELETE FROM migration_history WHERE name = 'AddFoldersInBin'",
]

/** The statements that undo 178, and 179 after it, on SQLite and Postgres (story 919). */
export const RESTORED_AS_DRAFTS_REWIND: readonly string[] = [
  ...FOLDERS_IN_BIN_REWIND,
  "DELETE FROM migration_history WHERE name = 'RestoredAsDrafts'",
]

/** The statements that undo 177, and 178 after it, on SQLite and Postgres (story 907): one answer settles a page. */
export const KEPT_BASES_REWIND: readonly string[] = [
  ...RESTORED_AS_DRAFTS_REWIND,
  'ALTER TABLE workspace_document DROP COLUMN kept_bases',
  "DELETE FROM migration_history WHERE name = 'AddKeptBases'",
]

/** The statements that undo 176, and 177 and 178 after it, on SQLite and Postgres (story 869). */
export const USER_HANDLES_REWIND: readonly string[] = [
  ...KEPT_BASES_REWIND,
  'DROP INDEX ux_user_account_handle',
  'ALTER TABLE user_account DROP COLUMN handle',
  'ALTER TABLE page_comment_told DROP COLUMN handle',
  "DELETE FROM migration_history WHERE name = 'AddUserHandles'",
]

/** The statements that undo 175, and those after it, on SQLite and Postgres (story 868). */
export const PERSON_PICTURES_REWIND: readonly string[] = [
  ...USER_HANDLES_REWIND,
  'ALTER TABLE user_account DROP COLUMN picture_left',
  'ALTER TABLE user_account DROP COLUMN service_picture_hash',
  'ALTER TABLE user_account DROP COLUMN service_picture_from',
  'ALTER TABLE user_account DROP COLUMN service_picture',
  'ALTER TABLE user_account DROP COLUMN own_picture',
  "DELETE FROM migration_history WHERE name = 'AddPersonPictures'",
]

/** The statement that undoes 174 on SQLite and Postgres (story 855): what it gave is given again. */
export const TABLE_NAMES_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'AddCustomTablesNames'",
]

/** The statements that undo 172, and 174 and 176 after it, on SQLite and Postgres (story 581): media as one file an item. */
export const MEDIA_LANGUAGES_REWIND: readonly string[] = [
  ...PERSON_PICTURES_REWIND,
  ...REJECTION_THREADS_REWIND,
  ...TABLE_NAMES_REWIND,
  'DROP TABLE media_file',
  'ALTER TABLE content_type DROP COLUMN leave_out_where_missing',
  "DELETE FROM migration_history WHERE name = 'AddMediaLanguages'",
]

/** The statements that undo 171 on SQLite and Postgres (story 824): no jobs a host carries out. */
export const EXTENSION_JOBS_REWIND: readonly string[] = [
  'DROP TABLE extension_job',
  "DELETE FROM migration_history WHERE name = 'AddExtensionJobs'",
]

/** The statements that undo 170 on SQLite and Postgres (story 809). */
export const SESSION_SIGNED_IN_WITH_REWIND: readonly string[] = [
  'ALTER TABLE user_login_session DROP COLUMN signed_in_with',
  "DELETE FROM migration_history WHERE name = 'AddSessionSignedInWith'",
]

/** The statements that undo 169 on SQLite and Postgres (story 799): no developer reports. */
export const DEVELOPER_REPORTS_REWIND: readonly string[] = [
  'DROP TABLE developer_report',
  "DELETE FROM migration_history WHERE name = 'AddDeveloperReports'",
]

/** The statements that undo 168 on SQLite and Postgres (story 790). */
export const WORKSPACE_RELEASES_REWIND: readonly string[] = [
  'ALTER TABLE workspace DROP COLUMN release_added_at',
  'ALTER TABLE workspace DROP COLUMN release_id',
  'DROP TABLE workspace_release',
  "DELETE FROM user_group_section WHERE app_alias = 'releases'",
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceReleases'",
]

/** The statements that undo 167 on SQLite and Postgres (story 789). */
export const SCHEDULED_CLASHES_REWIND: readonly string[] = [
  ...['about', 'answers', 'main'].map(
    (column) => `ALTER TABLE workspace DROP COLUMN go_live_${column}`,
  ),
  "DELETE FROM migration_history WHERE name = 'AddScheduledClashes'",
]

/** The statement that undoes 165 (story 794): the names it added stay; run again, it adds none. */
export const PUBLISHED_NAMES_REWIND: readonly string[] = [
  "DELETE FROM migration_history WHERE name = 'AddPublishedNames'",
]

/** The statements that undo 164 on SQLite and Postgres (story 793). */
export const WORKSPACE_NOW_LIVE_REWIND: readonly string[] = [
  'ALTER TABLE workspace DROP COLUMN now_live',
  "DELETE FROM migration_history WHERE name = 'AddWorkspaceNowLive'",
]

/** Undoes 166 (story 788): when each workspace goes live. */
export async function undoWorkspaceGoLive(db: Db): Promise<void> {
  for (const statement of MEDIA_LANGUAGES_REWIND) await db.exec(statement)
  for (const statement of EXTENSION_JOBS_REWIND) await db.exec(statement)
  for (const statement of SESSION_SIGNED_IN_WITH_REWIND) await db.exec(statement)
  for (const statement of DEVELOPER_REPORTS_REWIND) await db.exec(statement)
  for (const statement of WORKSPACE_RELEASES_REWIND) await db.exec(statement)
  for (const statement of SCHEDULED_CLASHES_REWIND) await db.exec(statement)
  for (const statement of WORKSPACE_GO_LIVE_REWIND) await db.exec(statement)
}

/** Undoes 164 (story 793): the pages an open workspace says now go live. */
export async function undoWorkspaceNowLive(db: Db): Promise<void> {
  await undoWorkspaceGoLive(db)
  for (const statement of PUBLISHED_NAMES_REWIND) await db.exec(statement)
  for (const statement of WORKSPACE_NOW_LIVE_REWIND) await db.exec(statement)
}

/** Undoes 163 (story 787): who held a workspace's request, and since when it is approved. */
export async function undoWorkspaceHolds(db: Db): Promise<void> {
  await undoWorkspaceNowLive(db)
  for (const statement of WORKSPACE_HOLDS_REWIND) await db.exec(statement)
}

/** Undoes 162 (story 765): the forms of before's tables, and the column on types. */
export async function undoFormsTablesDropped(db: Db): Promise<void> {
  await undoWorkspaceHolds(db)
  for (const statement of oldFormsRewind(db.dialect.types.timestamp)) await db.exec(statement)
}

/** Undoes 161 (story 764): the work each entry was handed to. */
export async function undoEntryWork(db: Db): Promise<void> {
  await undoFormsTablesDropped(db)
  for (const statement of ENTRY_WORK_REWIND) await db.exec(statement)
}

/** Undoes 160 (story 752): the finished runs of forms' handlers, deleted. */
export async function undoHandlerRunsEmptied(db: Db): Promise<void> {
  await undoEntryWork(db)
  for (const statement of HANDLER_RUNS_EMPTIED_REWIND) await db.exec(statement)
}

/** Undoes 159 (story 744): which answers were sensitive. */
export async function undoEntryAnswersMarked(db: Db): Promise<void> {
  await undoHandlerRunsEmptied(db)
  for (const statement of ENTRY_ANSWERS_MARKED_REWIND) await db.exec(statement)
}

/** Undoes 158 (story 740): what a form's type says. */
export async function undoFormTypes(db: Db): Promise<void> {
  await undoEntryAnswersMarked(db)
  for (const statement of FORM_TYPES_REWIND) await db.exec(statement)
}

/** Undoes 157 (story 730): the links between workspaces. */
export async function undoLinkedWorkspaces(db: Db): Promise<void> {
  await undoFormTypes(db)
  for (const statement of LINKED_WORKSPACES_REWIND) await db.exec(statement)
}

/** Undoes 156 (story 734): whose each scratch record is. */
export async function undoScratchRecordPeople(db: Db): Promise<void> {
  await undoLinkedWorkspaces(db)
  for (const statement of SCRATCH_RECORD_PEOPLE_REWIND) await db.exec(statement)
}

/** Undoes 155 (story 726): the scratch store. */
export async function undoScratchRecords(db: Db): Promise<void> {
  await undoScratchRecordPeople(db)
  for (const statement of SCRATCH_RECORDS_REWIND) await db.exec(statement)
}

/** Undoes 154 (story 725): each job's place. */
export async function undoJobPlaces(db: Db): Promise<void> {
  await undoScratchRecords(db)
  for (const statement of JOB_PLACES_REWIND) await db.exec(statement)
}

/** Undoes 153 (story 722): a workspace's actions may be its own again. */
export async function undoWorkspaceActions(db: Db): Promise<void> {
  await undoJobPlaces(db)
  for (const statement of WORKSPACE_ACTIONS_REWIND) await db.exec(statement)
}

/** Undoes 152 (story 692): a page's own requests may be there again. */
export async function undoPageRequestsRemoved(db: Db): Promise<void> {
  await undoWorkspaceActions(db)
  for (const statement of PAGE_REQUESTS_REMOVED_REWIND) await db.exec(statement)
}

/** Undoes 151 (story 708): every webhook kept in the database. */
export async function undoWebhooksInDatabase(db: Db): Promise<void> {
  await undoPageRequestsRemoved(db)
  for (const statement of WEBHOOKS_IN_DATABASE_REWIND) await db.exec(statement)
}

/** Undoes 150 (story 696): the choices recorded on a merge and a request. */
export async function undoMergeChoices(db: Db): Promise<void> {
  await undoWebhooksInDatabase(db)
  for (const statement of MERGE_CHOICES_REWIND) await db.exec(statement)
}

/** Undoes 149 (story 602): an analytics tool's figures kept. */
export async function undoAnalyticsFigures(db: Db): Promise<void> {
  await undoMergeChoices(db)
  for (const statement of ANALYTICS_FIGURES_REWIND) await db.exec(statement)
}

/** Undoes 148 (story 691): when each rollback's version was made. */
export async function undoRolledBackTo(db: Db): Promise<void> {
  await undoAnalyticsFigures(db)
  for (const statement of ROLLED_BACK_TO_REWIND) await db.exec(statement)
}

/** Undoes 147 (story 670): each person's own workspace named. */
export async function undoOwnWorkspacesNamed(db: Db): Promise<void> {
  await undoRolledBackTo(db)
  for (const statement of OWN_WORKSPACES_NAMED_REWIND) await db.exec(statement)
}

/** Undoes 146 (story 672): approvers told of a publish without approval. */
export async function undoApprovalNotices(db: Db): Promise<void> {
  await undoOwnWorkspacesNamed(db)
  for (const statement of APPROVAL_NOTICES_REWIND) await db.exec(statement)
}

/** Undoes 145 (story 674): workflows taken out of open workspaces. */
export async function undoWorkflowsInMain(db: Db): Promise<void> {
  await undoApprovalNotices(db)
  for (const statement of WORKFLOWS_IN_MAIN_REWIND) await db.exec(statement)
}

/** Undoes 144 (story 682): workspaces handed to a new owner. */
export async function undoWorkspaceHandovers(db: Db): Promise<void> {
  await undoWorkflowsInMain(db)
  for (const statement of WORKSPACE_HANDOVERS_REWIND) await db.exec(statement)
}

/** Undoes 143 (story 675): a merged workspace's comments kept with the change it made. */
export async function undoMergedComments(db: Db): Promise<void> {
  await undoWorkspaceHandovers(db)
  for (const statement of MERGED_COMMENTS_REWIND) await db.exec(statement)
}

/** Undoes 142 (story 666): each item of a workspace sent for approval marked. */
export async function undoWorkspaceMarks(db: Db): Promise<void> {
  await undoMergedComments(db)
  for (const statement of WORKSPACE_MARKS_REWIND) await db.exec(statement)
}

/** Undoes 141 (story 664): a workspace sent for approval. */
export async function undoWorkspaceRequests(db: Db): Promise<void> {
  await undoWorkspaceMarks(db)
  for (const statement of WORKSPACE_REQUESTS_REWIND) await db.exec(statement)
}

/** Undoes 140 (story 663): every group's areas and verbs by the names they had. */
export async function undoAreaNames(db: Db): Promise<void> {
  await undoWorkspaceRequests(db)
  for (const statement of AREA_NAMES_REWIND) await db.exec(statement)
}

/** Undoes 139 (story 655): a CI trust rule's groups. */
export async function undoRemoteTrustGroups(db: Db): Promise<void> {
  await undoAreaNames(db)
  await db.exec('ALTER TABLE remote_trust_rule DROP COLUMN group_keys')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddRemoteTrustRuleGroups'")
}

/** Undoes 138 (story 643): the agents and their sign-ins go. */
export async function undoAgentSignIn(db: Db): Promise<void> {
  await undoRemoteTrustGroups(db)
  await db.exec('DROP TABLE IF EXISTS agent_authorization')
  await db.exec('DROP TABLE IF EXISTS agent_client')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddAgentSignIn'")
}

/** Undoes 137 (story 642): a workspace called Main keeps the name it was renamed to. */
export async function undoMainWorkspace(db: Db): Promise<void> {
  await undoAgentSignIn(db)
  await db.exec("DELETE FROM migration_history WHERE name = 'RenameWorkspacesCalledMain'")
}

/** Undoes 136 (story 600): a job sent to a translation service. */
export async function undoTranslationService(db: Db): Promise<void> {
  await undoMainWorkspace(db)
  for (const column of TRANSLATION_SERVICE_COLUMNS)
    await db.exec(`ALTER TABLE translation_job DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddTranslationService'")
}

/** Undoes 135 (story 635): its rows keep the whole Library they were given. */
export async function undoGroupLibraryStart(db: Db): Promise<void> {
  await undoTranslationService(db)
  await db.exec("DELETE FROM migration_history WHERE name = 'GiveLibraryGroupsTheirLibrary'")
}

/** Undoes 134 (story 277): a group's shared fields and where its blueprints start. */
export async function undoGroupSharedFields(db: Db): Promise<void> {
  await undoGroupLibraryStart(db)
  for (const column of ['changes_shared_fields', 'start_blueprint_id', 'start_blueprint_key'])
    await db.exec(`ALTER TABLE user_group DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddGroupSharedFieldsAndBlueprints'")
}

/** Undoes 133 (story 596): the words that mean the same in site search. */
export async function undoSearchSynonyms(db: Db): Promise<void> {
  await undoGroupSharedFields(db)
  await db.exec('DROP TABLE IF EXISTS search_synonym')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSearchSynonyms'")
}

/** Undoes 132 (story 596): what a provider outside the database missed. */
export async function undoSearchQueueOutside(db: Db): Promise<void> {
  await undoSearchSynonyms(db)
  await db.exec('ALTER TABLE search_index_queue DROP COLUMN outside_failed_at')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSearchQueueOutside'")
}

/** Undoes 129 (story 603): what visitors search for, and the section it is in. */
export async function undoSiteSearchPhrases(db: Db): Promise<void> {
  await undoSearchQueueOutside(db)
  await db.exec('DROP TABLE IF EXISTS site_search_phrase')
  await db.exec("DELETE FROM user_group_section WHERE app_alias = 'insights'")
  await db.exec(
    "DELETE FROM migration_history WHERE name IN ('AddDefaultLanguagePages', 'ConvertDataTypeSettings')",
  )
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSiteSearchPhrases'")
}

/** Undoes 128 (story 578): the shop's ID token. */
export async function undoCommerceIdTokens(db: Db): Promise<void> {
  await undoSiteSearchPhrases(db)
  await db.exec('ALTER TABLE commerce_customer_sign_in DROP COLUMN id_sealed')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddCommerceIdTokens'")
}

/** Undoes 127 (story 599): which version a property came after. */
export async function undoPropertyAfterVersion(db: Db): Promise<void> {
  await undoCommerceIdTokens(db)
  await db.exec('ALTER TABLE property_type DROP COLUMN after_version_id')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddPropertyAfterVersion'")
}

/** Undoes 126 (story 585): translation jobs. */
export async function undoTranslationJobs(db: Db): Promise<void> {
  await undoPropertyAfterVersion(db)
  for (const table of ['translation_job_item', 'translation_job', 'translation_source'])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddTranslationJobs'")
}

/** Undoes 125 (story 588): site search's tags and dates. */
export async function undoSiteSearchFilters(db: Db): Promise<void> {
  await undoTranslationJobs(db)
  await db.exec('DROP TABLE IF EXISTS site_search_tag')
  await db.exec('ALTER TABLE site_search_document DROP COLUMN published_at')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSiteSearchFilters'")
}

/** Undoes 124 (story 583): comments on a page. */
export async function undoPageComments(db: Db): Promise<void> {
  await undoSiteSearchFilters(db)
  for (const table of [
    'page_comment_told',
    'page_comment_email',
    'page_comment',
    'page_comment_thread',
  ])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddPageComments'")
}

/** Undoes 123 (story 594): what each language served before a change. */
export async function undoChangePublishedBefore(db: Db): Promise<void> {
  await undoPageComments(db)
  await db.exec('DROP TABLE IF EXISTS change_published_before')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddChangePublishedBefore'")
}

/** Undoes 122 (story 592): a publish's languages and cleanup's records. */
export async function undoVersionHistory(db: Db): Promise<void> {
  await undoChangePublishedBefore(db)
  for (const table of [
    'content_version_record_change',
    'content_version_record',
    'content_version_language',
  ])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddVersionHistory'")
}

/** Undoes 121 (story 573): drops the customers' sign-ins. */
export async function undoCommerceCustomerSignIns(db: Db): Promise<void> {
  await undoVersionHistory(db)
  await db.exec('DROP TABLE IF EXISTS commerce_customer_sign_in')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddCommerceCustomerSignIns'")
}

export async function undoCommerceHandles(db: Db): Promise<void> {
  await undoCommerceCustomerSignIns(db)
  await db.exec('DROP TABLE IF EXISTS commerce_handle')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddCommerceHandles'")
}

/** Undoes 119 (story 542): the rows it deleted stay gone, and run again it deletes none. */
export async function undoFormsPlaceRetired(db: Db): Promise<void> {
  await undoCommerceHandles(db)
  await db.exec("DELETE FROM migration_history WHERE name = 'RetireFormsPlace'")
}

/** Undoes 118 (story 509): the column and the table it dropped, made again empty. */
export async function undoPageTemplatesDropped(db: Db): Promise<void> {
  const t = db.dialect.types
  await db.exec(
    `CREATE TABLE content_type_template (
       content_type_node_id ${t.integer} NOT NULL REFERENCES content_type (node_id),
       template_node_id ${t.integer} NOT NULL REFERENCES template (node_id),
       is_default ${t.boolean} NOT NULL,
       PRIMARY KEY (content_type_node_id, template_node_id)
     )`,
  )
  await db.exec(
    `ALTER TABLE document_version ADD COLUMN template_id ${t.integer} REFERENCES template (node_id)`,
  )
  await db.exec("DELETE FROM migration_history WHERE name = 'DropPageTemplates'")
}

/** Undoes 117 (story 511): the form handler tables take their old names again. */
export async function undoFormHandlerNames(db: Db): Promise<void> {
  for (const statement of FORM_HANDLER_NAMES_UNDO) await db.exec(statement)
  if (db.dialect.name === 'postgres')
    await db.exec(
      'ALTER TABLE form_workflow_secret RENAME CONSTRAINT form_handler_secret_pk TO form_workflow_secret_pk',
    )
  await db.exec("DELETE FROM migration_history WHERE name = 'RenameFormWorkflowsToHandlers'")
}

/** Undoes 052, which 050's undo calls first: it comes after it. */
export async function undoMediaMemberUploads(db: Db): Promise<void> {
  // 056 (story 225), 055, jobs (story 187), and 054, bundle grants (story 222),
  // come after it; 056's columns go with 054's table.
  // 059, forms in the Library (story 239), 058, bundle schema picks (story
  // 226), and 057, site settings types (story 058): columns on tables that stay.
  // 072, what each extension did (story 327): a table of its own.
  // 119, the Forms place retired (story 542): rows it deleted stay gone.
  await undoFormsPlaceRetired(db)
  // 118, a page's stored template dropped (story 509): the column and the table made again.
  await undoPageTemplatesDropped(db)
  // 117, a form's workflows are its handlers (story 511): the tables renamed back.
  await undoFormHandlerNames(db)
  // 116, the site's files by hash (story 493): four tables and a column on a table that stays.
  for (const table of SITE_FILE_TABLES) await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec('ALTER TABLE content_transfer_run DROP COLUMN tree_hash')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSiteFiles'")
  // 114, a push decision's comment (story 240): a column on a table that stays.
  await db.exec('ALTER TABLE remote_job DROP COLUMN decision_comment')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddPushDecisionComments'")
  // 113, templates' keys from their aliases (story 465): a table of its own; the keys stay.
  await db.exec('DROP TABLE IF EXISTS template_key')
  await db.exec("DELETE FROM migration_history WHERE name = 'DeriveTemplateKeys'")
  // 112, who may see a page in a workspace (story 460): columns on a table that stays.
  for (const column of ['access', 'base_access'])
    await db.exec(`ALTER TABLE workspace_document DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceAccess'")
  // 111, what an extension owns (story 459): a table of its own.
  await db.exec('DROP TABLE IF EXISTS extension_item')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddExtensionItems'")
  // 110, changes sent back (story 458): a table of its own.
  await db.exec('DROP TABLE IF EXISTS sent_back_change')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSentBackChanges'")
  // 109, a workspace's colour: a column on a table that stays.
  await db.exec('ALTER TABLE workspace DROP COLUMN colour')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceColour'")
  // 108, the File type's wording (story 450): rows that stay.
  await db.exec("DELETE FROM migration_history WHERE name = 'FileTypeWording'")
  // 107, a workspace shared with user groups (story 451): a table of its own.
  await db.exec('DROP TABLE IF EXISTS workspace_group')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceGroups'")
  // 106, links to Main (story 447): a table of its own.
  await db.exec('DROP TABLE IF EXISTS shared_link')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSharedLinks'")
  // 105, a member's manager (story 445): a column on a table that stays.
  await db.exec('ALTER TABLE member DROP COLUMN managed_by')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMemberManager'")
  // 104, webhook event names (story 440), and a webhook's workflows (story 441).
  await db.exec('ALTER TABLE webhook DROP COLUMN workflows')
  await db.exec("DELETE FROM migration_history WHERE name = 'RenameWebhookEvents'")
  // 103, a member resets their password (story 282): two tables of its own.
  for (const table of ['member_reset_token', 'rate_limit_hit'])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMemberPasswordReset'")
  // 102, service accounts' secrets (story 433): columns on a table that stays.
  for (const column of ['last_used_at', 'old_secret_hash', 'old_secret_until'])
    await db.exec(`ALTER TABLE user_client_credential DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddServiceAccountSecrets'")
  // 101, a key once in Main and once per workspace (story 436): its indexes, and the
  // site-wide UNIQUE back, rebuilding SQLite's node with foreign keys off, as the step does.
  await undoKeysPerWorkspace(db)
  // 100, Users in Settings (story 429): grants only, which a replay adds once.
  await db.exec("DELETE FROM migration_history WHERE name = 'PutUsersInSettings'")
  // 099, what a workspace is for: a column on a table that goes.
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceDescription'")
  // 098, Content as what a workspace holds (story 419): grants only, which a replay adds once.
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspacePlaces'")
  // 097, a workspace's schedules (story 414): a table of its own, and a column on one that stays.
  await db.exec('DROP TABLE IF EXISTS workspace_schedule')
  await db.exec('ALTER TABLE content_schedule DROP COLUMN change_key')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceSchedules'")
  // 096, a workspace's errors kept for every node (story 408): a table of its own.
  await db.exec('DROP TABLE IF EXISTS workspace_error')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceErrors'")
  // 095, a group's start nodes held by key (story 405): columns on a table that stays.
  for (const column of ['start_content_key', 'start_media_key', 'start_element_key'])
    await db.exec(`ALTER TABLE user_group DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddGroupStartKeys'")
  // 094, where site bundles staged as changes came from (story 399): tables of their own.
  await db.exec('DROP TABLE IF EXISTS change_source')
  await db.exec('DROP TABLE IF EXISTS change_source_staged')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddChangeSources'")
  // 093, the conflicts each workspace was told of (story 400): a table of its own.
  await db.exec('DROP TABLE IF EXISTS workspace_conflict_raised')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceConflictsRaised'")
  // 092, workspaces' processes as each node reports them (story 396): tables of their own.
  await db.exec('DROP TABLE IF EXISTS workspace_process')
  await db.exec('DROP TABLE IF EXISTS workspace_process_failure')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceProcesses'")
  // 091, what the served copy holds and notices for people (story 395): tables of their own.
  await db.exec('DROP TABLE IF EXISTS served_change')
  await db.exec('DROP TABLE IF EXISTS backoffice_notice')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddServedChanges'")
  // 090, a workspace's privacy (story 384): columns on workspaces, which 082's undo drops.
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspacePrivacy'")
  // 089, a value per environment (story 387): a column on values that stay.
  await db.exec('ALTER TABLE property_value DROP COLUMN environment')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddEnvironmentValues'")
  // 088, changes moved between sites (story 383): a table, and a column on workspaces.
  await db.exec('DROP TABLE IF EXISTS applied_change')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddChangeTransfer'")
  // 087, links to a workspace's site (story 379): a table of its own.
  await db.exec('DROP TABLE IF EXISTS workspace_link')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceLinks'")
  // 086, every change recorded (story 381): a table, and columns on runs that stay.
  await db.exec('DROP TABLE IF EXISTS change_item')
  for (const column of CHANGE_RUN_COLUMNS)
    await db.exec(`ALTER TABLE content_transfer_run DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddChanges'")
  // 085, a workspace's schema (story 376): two tables, columns, and the alias index
  // put back over every row.
  for (const table of WORKSPACE_SCHEMA_TABLES) await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec('DROP INDEX IF EXISTS ux_content_type_workspace_alias')
  await db.exec('DROP INDEX IF EXISTS ix_content_type_workspace')
  await db.exec('DROP INDEX IF EXISTS ix_data_type_workspace')
  await db.exec('DROP INDEX IF EXISTS ux_content_type_alias')
  for (const { table, columns } of WORKSPACE_SCHEMA_COLUMNS)
    for (const column of columns) await db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
  await db.exec('CREATE UNIQUE INDEX ux_content_type_alias ON content_type (alias)')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceSchema'")
  // 084, what a merge needs (story 380): columns on 082's tables.
  for (const { table, columns } of WORKSPACE_MERGE_COLUMNS)
    for (const column of columns) await db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaceMerge'")
  // 083, the places under Content (story 385): grants added to groups that stay.
  await db.exec(
    "DELETE FROM user_group_section WHERE app_alias IN ('pages', 'structure', 'components')",
  )
  await db.exec("DELETE FROM migration_history WHERE name = 'AddContentPlaces'")
  // 082, workspaces (story 375): tables of its own, and a column on four that stay.
  for (const { table, index } of WORKSPACE_COLUMNS) {
    await db.exec(`DROP INDEX IF EXISTS ${index}`)
    await db.exec(`ALTER TABLE ${table} DROP COLUMN workspace_id`)
  }
  for (const table of WORKSPACE_TABLES) await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddWorkspaces'")
  // 081, single-use tokens (story 368): 079's table, renamed; it goes with 079's undo.
  await db.exec('DROP INDEX IF EXISTS ux_single_use_token')
  await db.exec('DROP TABLE IF EXISTS single_use_token')
  await db.exec("DELETE FROM migration_history WHERE name = 'RenameSingleUseToken'")
  // 080, the actor an exchanged token names (story 366): columns on tables that stay.
  await db.exec('ALTER TABLE audit_entry DROP COLUMN actor_name')
  await db.exec('ALTER TABLE audit_entry DROP COLUMN actor_id')
  await db.exec('ALTER TABLE device_authorization DROP COLUMN actor_name')
  await db.exec('ALTER TABLE device_authorization DROP COLUMN actor_id')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddExchangeActor'")
  // 079, the remote's exchange for a person (story 364): a table, and columns on one that stays.
  await db.exec('DROP INDEX IF EXISTS ux_remote_exchange_id')
  await db.exec('DROP TABLE IF EXISTS remote_exchange_id')
  await db.exec('DROP INDEX IF EXISTS ix_external_login_identity')
  await db.exec('ALTER TABLE external_login DROP COLUMN identity_issuer')
  await db.exec('ALTER TABLE external_login DROP COLUMN identity_value')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddRemoteExchange'")
  // 078, command-line tokens (story 351): a table of its own; the verb it gave stays.
  await db.exec('DROP INDEX IF EXISTS ux_cli_token_name')
  await db.exec('DROP TABLE IF EXISTS cli_token')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddCliTokens'")
  // 077, a session viewing as groups (story 314): columns on a table that stays.
  await db.exec('ALTER TABLE user_login_session DROP COLUMN view_as_until')
  await db.exec('ALTER TABLE user_login_session DROP COLUMN view_as_groups')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSessionViewAs'")
  // 076, users' own start nodes (story 339): the table comes back, empty.
  const t = db.dialect.types
  await db.exec(
    `CREATE TABLE IF NOT EXISTS user_start_node (
       id ${t.identity},
       user_id ${t.integer} NOT NULL REFERENCES user_account (id),
       start_node ${t.integer} NOT NULL,
       start_node_type ${t.integer} NOT NULL
     )`,
  )
  await db.exec("DELETE FROM migration_history WHERE name = 'DropUserStartNodes'")
  // 075, the pruned verbs (story 338): a rewrite of rows, replayed harmlessly.
  await db.exec("DELETE FROM migration_history WHERE name = 'PruneGroupPermissions'")
  await db.exec('DROP TABLE IF EXISTS user_group_owner')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddUserGroupOwners'")
  await db.exec('DROP TABLE IF EXISTS form_workflow_secret')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddFormWorkflowSecrets'")
  await db.exec('DROP TABLE IF EXISTS extension_activity')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddExtensionActivity'")
  // 071, who granted user.delegate (story 325): a column on a table that stays.
  await db.exec('ALTER TABLE bundle_grant DROP COLUMN delegate_key')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddBundleGrantDelegate'")
  // 070, a content type's search and sharing values (story 317): a column on a table that stays.
  await db.exec('ALTER TABLE content_type DROP COLUMN seo')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddContentTypeSeo'")
  // 069, trusted signers (story 316): a table of its own, and a column on one that stays.
  await db.exec('DROP TABLE IF EXISTS trusted_signer')
  await db.exec('ALTER TABLE content_transfer_run DROP COLUMN signed_by')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddTrustedSigners'")
  // 068, what a Bundle Editor definition builds (story 312): a column on a table that stays.
  await db.exec('ALTER TABLE bundle DROP COLUMN kind')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddBundleKind'")
  // 067, extensions' settings (story 310): a table of its own.
  await db.exec('DROP TABLE IF EXISTS extension_setting')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddExtensionSettings'")
  // 066, what a grant reaches (story 308): columns on a table that stays.
  await db.exec('ALTER TABLE bundle_grant DROP COLUMN act_as')
  await db.exec('ALTER TABLE bundle_grant DROP COLUMN origins')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddBundleGrantReach'")
  // 065, what kind of bundle a run applied (story 306): a column on a table that stays.
  await db.exec('ALTER TABLE content_transfer_run DROP COLUMN bundle_type')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddTransferRunBundleType'")
  // 063, search removals (story 273): a table of its own.
  await db.exec('DROP TABLE IF EXISTS search_removal')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSearchRemovals'")
  await db.exec("DELETE FROM migration_history WHERE name = 'AddImageAltText'")
  // 062, the Media tree folders first (story 246): a column and its index on node.
  await db.exec('DROP INDEX IF EXISTS ix_node_parent_tree')
  await db.exec('ALTER TABLE node DROP COLUMN tree_group')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMediaTreeOrder'")
  // 061, trust rules and CI tokens (story 160): tables of their own.
  await db.exec('DROP TABLE IF EXISTS remote_ci_token')
  await db.exec('DROP TABLE IF EXISTS remote_trust_rule')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddRemoteTrust'")
  // 060 (story 238) only deleted rows, so undoing it is forgetting it ran.
  await db.exec("DELETE FROM migration_history WHERE name = 'MoveBundlesIntoSettings'")
  await db.exec('DROP INDEX IF EXISTS ix_form_entry_library')
  await db.exec('ALTER TABLE form_entry DROP COLUMN library_key')
  await db.exec('ALTER TABLE content_type DROP COLUMN form_key')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddFormLibrary'")
  await db.exec('ALTER TABLE bundle DROP COLUMN schema_picks')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddBundleSchemaPicks'")
  await db.exec('ALTER TABLE content_type DROP COLUMN site_settings')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddSiteSettingsTypes'")
  await db.exec("DELETE FROM migration_history WHERE name = 'DisableBundles'")
  await db.exec('DROP TABLE IF EXISTS job_schedule')
  await db.exec('DROP INDEX IF EXISTS ix_job_owner')
  await db.exec('DROP INDEX IF EXISTS ix_job_due')
  await db.exec('DROP TABLE IF EXISTS job')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddJobs'")
  await db.exec('DROP TABLE IF EXISTS bundle_grant')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddBundleGrants'")
  await db.exec('DROP TABLE IF EXISTS media_access_member')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMediaMemberGrants'")
  for (const column of ['member_types', 'member_max_bytes'])
    await db.exec(`ALTER TABLE media_access DROP COLUMN ${column}`)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMediaMemberUploads'")
}

/** Undoes 051, which 050's undo calls first: it comes after it. */
export async function undoMediaPagingIndexes(db: Db): Promise<void> {
  await db.exec('DROP INDEX IF EXISTS ix_node_parent_sort')
  await db.exec('DROP INDEX IF EXISTS ix_cache_instruction_checkpoint')
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMediaPagingIndexes'")
}

/**
 * Undoes what migrations 010 onward did — their tables, dependants first, 011's
 * column rename, the table renames in 018 and 027, 031–032's search index, 033's
 * audit log and 034's columns —
 * so a test can rewind the recorded state to before them and migrate forward again.
 *
 * Every migration that creates or renames something needs its undo here, or the
 * replay runs its `CREATE TABLE` against a table that is already there.
 */
export async function undoMigrationsSinceContentEditing(db: Db): Promise<void> {
  // 052, 051 and 050
  await undoMediaAccess(db)
  // 049
  await db.exec('DROP TABLE IF EXISTS content_applied')
  // 047
  await db.exec('DROP TABLE IF EXISTS content_checkpoint')
  await db.exec('ALTER TABLE cache_instruction DROP COLUMN checkpoint')
  await db.exec('ALTER TABLE server DROP COLUMN served_checkpoint')
  await db.exec('ALTER TABLE server DROP COLUMN served_at')
  // 046
  await db.exec('DROP INDEX IF EXISTS ux_content_notification_event')
  await db.exec('ALTER TABLE content_notification DROP COLUMN event_id')
  await db.exec('DROP INDEX IF EXISTS ux_webhook_delivery_event')
  await db.exec('ALTER TABLE webhook_delivery DROP COLUMN event_id')
  await db.exec('DROP TABLE IF EXISTS content_event')
  // 044
  await db.exec('ALTER TABLE approval_request DROP COLUMN schedule')
  // 043
  await db.exec('DROP INDEX IF EXISTS ix_user_notification_node_action')
  await db.exec('DROP TABLE IF EXISTS content_notification')
  // 042
  await db.exec('ALTER TABLE document DROP COLUMN trashed_date')
  // 041
  await db.exec('DROP TABLE IF EXISTS remote_job')
  await db.exec('DROP TABLE IF EXISTS device_authorization')
  // 040
  await db.exec('DROP TABLE IF EXISTS two_factor_recovery_code')
  await db.exec('DROP TABLE IF EXISTS two_factor_login')
  // 039: SQLite's FTS table, then the table its triggers are on, which takes them with it.
  await db.exec('DROP TABLE IF EXISTS site_search_document_fts')
  await db.exec('DROP TABLE IF EXISTS site_search_document')
  await db.exec('ALTER TABLE property_type DROP COLUMN site_search')
  await db.exec('ALTER TABLE content_type DROP COLUMN site_search')
  // 038
  for (const table of ['approval_history', 'approval_step', 'approval_request'])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  // 037
  await db.exec('DROP TABLE IF EXISTS delivery_member_token')
  // 036
  for (const table of ['transfer_answer', 'transfer_pending'])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  // 035
  for (const table of ['webhook_log', 'webhook_delivery', 'webhook'])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
  await db.exec('ALTER TABLE form_entry_value DROP COLUMN label')
  await db.exec('ALTER TABLE server DROP COLUMN crombolo_version')
  await db.exec('DROP TABLE IF EXISTS audit_entry')
  // 032's column, and 031's index and queue. SQLite's FTS table and its triggers
  // go with them: the triggers are dropped with the table they are on.
  await db.exec('ALTER TABLE property_type DROP COLUMN searchable')
  await db.exec('DROP TABLE IF EXISTS search_document_fts')
  await db.exec('DROP TABLE IF EXISTS search_index_queue')
  await db.exec('DROP TABLE IF EXISTS search_document')
  // 018 renamed the report table, so the replay would rename an absent one.
  await db.exec('DROP INDEX IF EXISTS ix_change_report_subject')
  await db.exec('ALTER TABLE change_report DROP COLUMN source')
  await db.exec('ALTER TABLE change_report DROP COLUMN scope')
  await db.exec('ALTER TABLE change_report RENAME TO upgrade_report')
  await db.exec(
    'CREATE INDEX ix_upgrade_report_subject ON upgrade_report (code, subject_key, property_alias, culture)',
  )
  await db.exec('ALTER TABLE user_account RENAME COLUMN is_locked_out TO is_disabled')
  await db.exec('ALTER TABLE document_culture_variation DROP COLUMN published_event_id')
  await db.exec('ALTER TABLE document_culture_variation DROP COLUMN published_name')
  // 021's column on `server`.
  await db.exec('ALTER TABLE server DROP COLUMN role')
  // 027 renamed 022's table, so the replay would rename an absent one.
  await db.exec('DROP INDEX IF EXISTS ux_bundle_name')
  await db.exec('ALTER TABLE bundle RENAME TO created_package')
  await db.exec('CREATE UNIQUE INDEX ux_created_package_name ON created_package (name)')
  for (const table of [
    // 022
    'created_package',
    'form_workflow_run',
    'form_entry_value',
    'form_entry',
    'content_transfer_change',
    'content_transfer_run',
    'assistant_change',
    'assistant_changeset',
    'redirect_url',
    'public_access_rule',
    'public_access',
    'external_login_token',
    'external_login',
    'member_group_member',
    'member',
    'log_viewer_query',
    'dictionary_text',
    'dictionary_item',
    'user_client_credential',
    'user_token',
    'user_data',
    'user_group_language',
    'content_schedule',
    'user_notification',
    'domain',
  ])
    await db.exec(`DROP TABLE IF EXISTS ${table}`)
}

/**
 * Written by a migration rather than by seeding, so emptying these leaves nothing
 * to put them back: the migrations are exactly what the fast path skips.
 *
 * `key_value` holds the applied-state row the skip depends on, `migration_history`
 * the ledger, and `schema_state` the row a value migration installs — without
 * which every write fails with "the database is not installed".
 */
const MIGRATION_OWNED = ['migration_history', 'key_value', 'schema_state']

/**
 * Empties an already-migrated schema instead of rebuilding it.
 *
 * Dropping the schema makes `createServer` replay every framework migration, and
 * the schema it rebuilds is identical each time: that replay was 644 ms of the
 * 818 ms a Postgres test spent before it had even begun, against 97 ms for the
 * same work on SQLite. Truncating instead costs 62 ms, and seeding is idempotent
 * and keys off the data being absent, so it still runs.
 *
 * Returns false when the schema is not at the state this code expects — nothing
 * migrated yet, a `freshDb` test having dropped it, or a migration test having
 * rewound it — leaving the caller to rebuild.
 */
async function emptyMigratedSchema(db: Db): Promise<boolean> {
  try {
    if ((await pendingMigrations(db, cromboloPlan)).length > 0) return false
  } catch {
    // Thrown when the database is ahead of this code; rebuilding is the answer.
    return false
  }
  const tables = (
    await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    )
  )
    .map((row) => row.table_name)
    .filter((name) => !MIGRATION_OWNED.includes(name))
  // Custom tables are not core's: a fresh install has none, so their ledger
  // rows go with their schemas (`dropOwners`), and each chain starts again
  // exactly as it would on a new database.
  await db.exec('DELETE FROM migration_history WHERE bundle IS NOT NULL')
  if (tables.length === 0) return false

  // Read from the catalogue rather than listed here, so a migration that adds a
  // table does not quietly leave it leaking state between tests.
  //
  // One statement, and deliberately not CASCADE: every table referencing another
  // is in the list already, whereas CASCADE would additionally reach whatever
  // references what is being emptied. `RESTART IDENTITY` so sequences start where
  // a rebuilt schema would leave them.
  await db.exec(`TRUNCATE ${tables.map((name) => `"${name}"`).join(', ')} RESTART IDENTITY`)
  // Everything except the applied-state row, which is what the skip depends on.
  await db.exec('DELETE FROM key_value WHERE key <> ?', [MIGRATION_STATE_KEY])
  // The migration-installed row, and nothing a test synced on top of it: the
  // content tables referencing those rows have just been emptied, so the only
  // thing left to match a fresh install is the first row.
  await db.exec('DELETE FROM schema_state WHERE id <> (SELECT min(id) FROM schema_state)')
  // The saved searches a migration installs. Emptied with the rest rather than
  // held back, because tests add and remove their own and one left behind by a
  // failure would follow the next test — so they are put back from the list the
  // migration itself installs, which keeps one source of truth.
  const searches = new LogSearchRepository(db)
  for (const search of DEFAULT_LOG_SEARCHES) await searches.create(search.name, search.query)
  // The content checkpoint's one row, as migration 047 installs it.
  await db.exec('INSERT INTO content_checkpoint (id, n) VALUES (1, 0)')
  return true
}

/**
 * Drops the site's and bundles' schemas in this database, and the roles made
 * for them (story 189). A role belongs to the whole server, so only those whose
 * comment names this database are touched.
 */
export async function dropOwners(db: Db): Promise<void> {
  if (db.dialect.name !== 'postgres') return
  const schemas = await db.query<{ name: string }>(
    `SELECT nspname AS name FROM pg_namespace WHERE nspname = 'site' OR nspname LIKE 'bundle\\_%'`,
  )
  for (const { name } of schemas) await db.exec(`DROP SCHEMA IF EXISTS "${name}" CASCADE`)
  const roles = await db.query<{ name: string }>(
    `SELECT rolname AS name FROM pg_roles
     WHERE shobj_description(oid, 'pg_authid') = 'crombolo custom tables for ' || current_database()`,
  )
  for (const { name } of roles) await db.exec(`DROP ROLE IF EXISTS "${name}"`)
}

/**
 * A run's Postgres tests share its database (one per run: `isolate.ts`), so the
 * data is cleared before a server boots — otherwise seeding is skipped as
 * already done and state leaks between tests and files. SQLite gets a private
 * in-memory database and needs nothing.
 */
export async function resetPostgresSchema(): Promise<void> {
  if (dialectUnderTest !== 'postgres') return
  // An earlier site in the same file may still be finishing a job, which Postgres can
  // find deadlocked with the reset and cancel the reset over. That is safe to try again.
  for (let attempt = 1; ; attempt++) {
    try {
      return await resetOnce()
    } catch (error) {
      if (attempt >= 5 || (error as { errno?: string }).errno !== '40P01') throw error
      await Bun.sleep(100 * attempt)
    }
  }
}

async function resetOnce(): Promise<void> {
  await ensurePublicSchema()
  const db = await connect({ poolSize: 1 })
  try {
    await dropOwners(db)
    if (await emptyMigratedSchema(db)) return
    // One transaction, because DDL is transactional in Postgres and the drop and
    // the create must not be separable. A test that times out between them — which
    // a slow machine makes possible — leaves the database with no `public` schema,
    // and every later file then fails with "no schema has been selected to create
    // in", which looks like a dozen unrelated bugs rather than one interrupted
    // reset. Rolled back, the worst case is a reset that did not happen.
    await db.transaction(async (tx) => {
      await tx.exec('DROP SCHEMA IF EXISTS public CASCADE')
      await tx.exec('CREATE SCHEMA public')
      // Qualified for the same reason as in `freshDb`: an interrupted run leaves no
      // schema, and an unqualified CREATE EXTENSION then fails for good.
      await tx.exec('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public')
    })
  } finally {
    await db.close()
  }
}
