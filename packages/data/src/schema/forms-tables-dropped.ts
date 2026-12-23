/**
 * Migration 162 — what the forms of before 0.109.0 left in the database is dropped (story 765):
 * their handlers' runs and secret headers, and which form a content type was made from. Refused,
 * before any step runs, while a Library form of before or an unfinished run is there.
 * docs/packaging-and-upgrades.md, "Forms as they were before".
 */
import { CONVERT_FORMS, ObjectTypes } from '@crombolo/core'
import type { Kysely } from 'kysely'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { hasColumn, type Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_ENTRY_WORK } from './entry-work.ts'

export const STATE_FORMS_TABLES_DROPPED = '{3d8f6b20-0162-4c9e-a715-2e9b4d7c0162}'

/** A Library form of before, in the recycle bin or a workspace too. */
export interface OldLibraryForm {
  key: string
  name: string
}

/** A run of a form's handler that has not finished. */
export interface OldHandlerRun {
  id: string
  formAlias: string
  handlerName: string
  state: 'pending' | 'running'
}

/** What of the forms of before stops them being dropped. */
export interface OldForms {
  library: OldLibraryForm[]
  runs: OldHandlerRun[]
}

type Untyped = Kysely<Record<string, Record<string, unknown>>>
/** Untyped: what is read here is gone from the generated types. */
const untyped = (db: Db) => db.q as unknown as Untyped

/** Reads it from a database at any state: a table or a column not made yet holds nothing. */
export async function oldFormsHeld(db: Db): Promise<OldForms> {
  const library = (await hasColumn(db, 'content_type', 'form_key'))
    ? await untyped(db)
        .selectFrom('content as c')
        .innerJoin('node as n', 'n.id', 'c.node_id')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .select(['n.unique_id', 'n.text'])
        .where('ct.form_key', 'is not', null)
        .orderBy('n.text')
        .execute()
    : []
  return {
    library: library.map((row) => ({
      key: String(row.unique_id).toLowerCase(),
      name: String(row.text ?? ''),
    })),
    // Before 0.93.0 the queue had another name (migration 117).
    runs: [
      ...(await runsIn(db, 'form_handler_run', 'handler_name')),
      ...(await runsIn(db, 'form_workflow_run', 'workflow_name')),
    ],
  }
}

async function runsIn(db: Db, table: string, name: string): Promise<OldHandlerRun[]> {
  if (!(await hasColumn(db, table, name))) return []
  const rows = await untyped(db)
    .selectFrom(table)
    .select(['id', 'form_alias', `${name} as name`, 'state'])
    .where('state', 'in', ['pending', 'running'])
    .orderBy('create_date')
    .execute()
  return rows.map((row) => ({
    id: String(row.id).toLowerCase(),
    formAlias: String(row.form_alias),
    handlerName: String(row.name),
    state: row.state as OldHandlerRun['state'],
  }))
}

/** What a Library form of before is, and the way on. Pure. */
export const oldLibraryFormSays = ({ name }: OldLibraryForm): string =>
  `the Library form "${name}" is as it was before 0.109.0: install 0.109.0, run \`${CONVERT_FORMS}\` and \`crombolo upgrade\` there, then upgrade to this release`

/** What an unfinished run is, and the way on. Pure. */
export const oldHandlerRunSays = ({ id, formAlias, handlerName, state }: OldHandlerRun): string =>
  state === 'running'
    ? `"${handlerName}" of the form "${formAlias}" is running (${id}): wait until it is done`
    : `"${handlerName}" of the form "${formAlias}" is still waiting (${id}): let it finish on the release before 0.109.0, or drop it on 0.109.0 with \`crombolo jobs drop ${id}\``

export const formsTablesDroppedMigration: Migration = {
  from: STATE_ENTRY_WORK,
  to: STATE_FORMS_TABLES_DROPPED,
  name: 'DropOldForms',
  kind: 'contract',
  contracts: ['AddFormWorkflowRuns', 'AddFormWorkflowSecrets', 'AddFormLibrary'],
  release: '0.110.0',
  async refuses(db: Db) {
    const { library, runs } = await oldFormsHeld(db)
    return [...library.map(oldLibraryFormSays), ...runs.map(oldHandlerRunSays)]
  },
  async up(db: Db) {
    await dropTypesMadeFromForms(db)
    const ops = schemaOps(db)
    await ops.dropColumn('content_type', 'form_key')
    await ops.dropTable('form_handler_run')
    await ops.dropTable('form_handler_secret')
  },
}

/**
 * Retires each type a form had for its Library forms, which nothing is of, and takes away the
 * folder "Forms" that held them. Statements only, never a read, so the upgrade can be planned.
 */
async function dropTypesMadeFromForms(db: Db): Promise<void> {
  const q = untyped(db)
  const made = () =>
    q.selectFrom('content_type').select('node_id').where('form_key', 'is not', null)
  await q
    .updateTable('content_type')
    .set({ retired_at: DbDate.toDb(new Date()) })
    .where('form_key', 'is not', null)
    .where('retired_at', 'is', null)
    .execute()
  // Marked first, as nothing tells it from an empty folder of the site's once its types are out.
  const mark = STATE_FORMS_TABLES_DROPPED
  await q
    .updateTable('node')
    .set({ text: mark })
    .where('text', '=', 'Forms')
    .where('node_object_type', '=', ObjectTypes.DocumentTypeContainer)
    .where('id', 'in', q.selectFrom('node').select('parent_id').where('id', 'in', made()))
    .where('id', 'not in', q.selectFrom('node').select('parent_id').where('id', 'not in', made()))
    .execute()
  const folder = () => q.selectFrom('node').select('id').where('text', '=', mark)
  await q
    .updateTable('node')
    .set({ parent_id: -1, level: 1, path: sql`'-1,' || CAST(id AS TEXT)` })
    .where('parent_id', 'in', folder())
    .execute()
  await q.deleteFrom('node').where('text', '=', mark).execute()
}
