/**
 * Migration 145 — workflows are set in Main (story 674): an open workspace's copy of each
 * file in `components/workflows/` goes from its list, changed or not, so no workspace holds
 * a workflow. `crombolo upgrade check` names, before it runs, each workspace whose changes
 * to a workflow it takes out (`workflowChangesInWorkspaces`). docs/workflows.md.
 *
 * The folder is written out here, not read from `@crombolo/schema`, so the step stays as it
 * ran whatever later releases call the folder.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_WORKSPACE_HANDOVERS } from './workspace-handovers.ts'

export const STATE_WORKFLOWS_IN_MAIN = '{5e2b8d14-0145-4a6c-9f3e-1c7d4b8a0145}'

const WORKFLOW_FILES = 'components/workflows/%'

export const workflowsInMainMigration: Migration = {
  from: STATE_WORKSPACE_HANDOVERS,
  to: STATE_WORKFLOWS_IN_MAIN,
  name: 'TakeWorkflowsOutOfWorkspaces',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    await db.q
      .deleteFrom('workspace_file')
      .where('path', 'like', WORKFLOW_FILES)
      .where('workspace_id', 'in', (eb) =>
        eb.selectFrom('workspace').select('id').where('state', '=', 'open'),
      )
      .execute()
  },
}

/** Each open workspace with a change to a workflow, and the files it changed, by name. */
export async function workflowChangesInWorkspaces(
  db: Db,
): Promise<Array<{ workspace: string; files: string[] }>> {
  const rows = await db.q
    .selectFrom('workspace_file as f')
    .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
    .select(['w.name', 'f.path', 'f.base_hash', 'f.hash'])
    .where('w.state', '=', 'open')
    .where('f.path', 'like', WORKFLOW_FILES)
    .orderBy('w.name')
    .orderBy('f.path')
    .execute()
    .catch(() => [])
  const out = new Map<string, string[]>()
  for (const row of rows) {
    if ((row.base_hash ?? null) === (row.hash ?? null)) continue
    const name = String(row.name)
    out.set(name, [...(out.get(name) ?? []), String(row.path)])
  }
  return [...out].map(([workspace, files]) => ({ workspace, files }))
}
