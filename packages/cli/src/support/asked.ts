/** Whoever is at this command line, asking for a content operation on this folder's site. */
import {
  bootstrapDatabase,
  siteDocumentOperations,
  siteElementOperations,
  siteMediaOperations,
  siteTriedOperations,
  siteUnopenedOperations,
} from '@crombolo/server'
import type { ContentAsked } from '@crombolo/server/content-commands'
import { commandActor, signedInPerson } from './acting.ts'
import { openedHere } from './in-workspace.ts'
import { actingPrincipal } from './people.ts'
import { siteConfig } from './site.ts'
import { opensNew } from './workspace-name.ts'

export interface AskedFlags {
  workspace?: string
  'skip-approval'?: boolean
  'without-approval'?: boolean
  reason?: string
}

export const askedHere = (flags: AskedFlags = {}): ContentAsked => ({
  person: signedInPerson(),
  principal: actingPrincipal(),
  actor: () =>
    commandActor({
      skipApproval: flags['skip-approval'],
      withoutApproval: flags['without-approval'],
      ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
    }),
  libraryActor: () => commandActor(),
  ...(flags.workspace !== undefined ? { workspace: flags.workspace } : {}),
  opens: opensNew(),
  async withSite(work) {
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      return await work({
        db,
        config,
        by: `cli:${config.nodeId}`,
        openWorkspace: (name) => openedHere(db, config, name),
        unopened: (name) => siteUnopenedOperations(db, config, name),
        tried: (workspace) => siteTriedOperations(db, config, workspace),
        documents: async (workspace) =>
          (await siteDocumentOperations(db, config, { workspace })).operations,
        media: (workspace) => siteMediaOperations(db, config, { workspace }),
        library: (workspace) => siteElementOperations(db, config, { workspace }),
      })
    } finally {
      await db.close()
    }
  },
})
