/**
 * Changes of Main's definitions as files, taken in by the database and put in the site's own files
 * together or not at all (story 1097). docs/architecture.md, "Work that writes the database and files".
 */
import { join, relative } from 'node:path'
import type { PortFailure } from '@crombolo/api-management/domain'
import type { Db, NodeSchemaState } from '@crombolo/data'
import { emptySyncReport, loadSchemaDirectory, type SyncReport } from '@crombolo/schema'
import { type SchemaFiles, savedWhole, schemaFiles } from './adapters/schema-files.ts'
import type { CromboloConfig } from './config.ts'
import { syncSchemaDirectory } from './schema.ts'
import { filesHeldBack } from './schema-follow.ts'

export type DefinitionDirs = Required<Pick<SchemaFiles, 'schemaDir' | 'componentsDir'>>

/** A change refused from inside it, so that none of it is kept. */
export class NotTaken<Refusal> extends Error {
  constructor(readonly refusal: Refusal) {
    super('The change was refused.')
  }
}

/** Where a file of the site is in a copy of its definitions. */
export const inCopy = (site: DefinitionDirs, copy: DefinitionDirs, file: string): string => {
  const under = relative(site.componentsDir, file)
  return under.startsWith('..')
    ? join(copy.schemaDir, relative(site.schemaDir, file))
    : join(copy.componentsDir, under)
}

/** The sync took the files: they are the database's now, or were already. */
export const wasTaken = ({ action }: SyncReport): boolean =>
  action === 'applied' || action === 'skipped-same'

export type SyncedSave = { report: SyncReport } | { failure: PortFailure }

/**
 * Runs `edit` on a copy of the site's definitions and syncs the database from it. Where the sync
 * takes them, `kept` runs in its transaction, and the site's files follow once it has committed.
 */
export async function savedSynced(
  db: Db,
  config: CromboloConfig,
  node: { nodeId: string; state?: NodeSchemaState },
  change: {
    edit(copy: DefinitionDirs): void | Promise<void>
    kept?(tx: Db): Promise<unknown>
    forceRetireTypes?: boolean
    redirects?: boolean
    /** What members filled in that may go; what else would go is refused. */
    answersAccepted?: readonly string[] | undefined
    /** With no member saved meanwhile. */
    holdsMembers?: boolean
  },
): Promise<SyncedSave> {
  const held = filesHeldBack(config)
  if (held) return { report: emptySyncReport('refused', { reason: held }) }
  let report: SyncReport | undefined
  let was: Pick<NodeSchemaState, 'version' | 'revision'> | undefined
  const files = schemaFiles(config)
  const done = await savedWhole(
    db,
    // What isn't to be changed by hand here may still be swept.
    { ...files, writable: true },
    async (tx, on) => {
      const copy = on as DefinitionDirs & SchemaFiles
      was = node.state && { version: node.state.version, revision: node.state.revision }
      report = await syncSchemaDirectory(
        tx,
        { ...config, schemaDir: copy.schemaDir, componentsDir: copy.componentsDir },
        {
          nodeId: node.nodeId,
          revision: config.schemaRevision,
          ...(node.state ? { state: node.state } : {}),
        },
        {
          running: true,
          copied: true,
          ...(change.redirects ? { redirects: true } : {}),
          ...(change.forceRetireTypes ? { forceRetireTypes: true } : {}),
          ...(change.answersAccepted ? { answersAccepted: change.answersAccepted } : {}),
        },
      )
      if (!wasTaken(report))
        return { ok: false as const, status: 409, reason: report.reason ?? 'refused' }
      await change.kept?.(tx)
      await copy.onChanged?.()
      return { ok: true as const }
    },
    {
      holdsMembers: change.holdsMembers === true,
      // The sync moves the server's state on before it is known to be kept.
      undone: () => {
        if (node.state && was) Object.assign(node.state, was)
      },
      async first(on) {
        const copy = on as DefinitionDirs
        await change.edit(copy)
        return loadSchemaDirectory(copy.schemaDir, { componentsDir: copy.componentsDir }).set
      },
    },
  )
  if (done.ok) return { report: report as SyncReport }
  return report && !wasTaken(report) ? { report } : { failure: done }
}
