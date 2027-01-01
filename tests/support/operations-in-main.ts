/** The page operations of a process that serves nothing, as the command line has them, in a workspace. */
import type { DocumentOperations } from '@crombolo/content'
import { WorkspaceRepository } from '@crombolo/data'
import { siteDocumentOperations } from '@crombolo/server'
import type { Harness } from './harness.ts'
import { inMain } from './in-main.ts'

/** Runs `change` with those of a new workspace, which is published once it has run. */
export const operationsInMain = <T>(
  h: Harness,
  change: (there: DocumentOperations) => Promise<T>,
): Promise<T> =>
  inMain(h, async ({ workspace: key }) => {
    const { db, config } = h.server
    const workspace = await new WorkspaceRepository(db).byKey(key)
    if (!workspace) throw new Error(`There is no workspace ${key}.`)
    return change((await siteDocumentOperations(db, config, { workspace })).operations)
  })
