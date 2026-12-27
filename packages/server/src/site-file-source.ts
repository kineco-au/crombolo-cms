/** Story 493: what reads the site's files for a command that runs without the server's own wiring. */
import { currentSchemaState, type Db, type Workspace } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import type { SiteFileSource } from './site-files.ts'
import {
  createWorkspaceSchema,
  type WorkspaceEdit,
  type WorkspaceSchema,
} from './workspace-schema.ts'

export const siteFileSourceFor = (db: Db, config: CromboloConfig): Promise<SiteFileSource> =>
  siteFileSchemaFor(db, config)

export async function siteFileSchemaFor(db: Db, config: CromboloConfig): Promise<WorkspaceSchema> {
  const state = await currentSchemaState(db)
  return createWorkspaceSchema(db, config, {
    nodeId: config.nodeId,
    nodeState: { version: state.version, revision: state.revision },
  })
}

/**
 * Story 684: files written into a workspace rather than Main, from Main's text: the command
 * line's `--workspace` on a command that changes types and code or settings.
 */
export async function editInWorkspace(
  db: Db,
  config: CromboloConfig,
  workspace: Workspace,
  files: ReadonlyArray<WorkspaceEdit>,
): Promise<void> {
  const schema = await siteFileSchemaFor(db, config)
  await schema.edit({ id: workspace.id, key: workspace.key }, files)
}

/** Story 923: what a workspace changed of the definitions and components, as `editInWorkspace` starts from it. */
export async function workspaceChangedOverMain(
  db: Db,
  config: CromboloConfig,
  workspace: { id: number },
): Promise<Map<string, string | null>> {
  return (await siteFileSchemaFor(db, config)).changedOverMain(workspace.id)
}
