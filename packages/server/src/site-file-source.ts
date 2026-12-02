/** Story 493: what reads the site's files for a command that runs without the server's own wiring. */
import { currentSchemaState, type Db } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import type { SiteFileSource } from './site-files.ts'
import { createWorkspaceSchema } from './workspace-schema.ts'

export async function siteFileSourceFor(db: Db, config: CromboloConfig): Promise<SiteFileSource> {
  const state = await currentSchemaState(db)
  return createWorkspaceSchema(db, config, {
    nodeId: config.nodeId,
    nodeState: { version: state.version, revision: state.revision },
  })
}
