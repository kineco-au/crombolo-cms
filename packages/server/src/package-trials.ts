/** Story 1220: what a publish asks of the packages it changes: `package-trial.ts` for these workspaces. */
import { join } from 'node:path'
import { type Db, type Workspace, WorkspaceFileRepository, workspaceHolds } from '@crombolo/data'
import { PACKAGES_CHANGED, packagesHere, TRIED_CHANGED, tryPackages } from './package-trial.ts'
import { type FoldersAfter, folderOf, packagesAfter, siteCodeIn } from './published-code.ts'
import type { FileMergePlan, WorkspaceSchema } from './workspace-schema.ts'

/** The packages a publish of some workspaces changes, as they stood before it. */
export interface TriedPackages {
  changes: boolean
  /** Why they can't be installed, tried. */
  refused(): Promise<string | undefined>
  /** Asked in the publish's transaction as each is planned: why it isn't what was tried. */
  since(tx: Db, workspace: number, plans: readonly FileMergePlan[]): Promise<string | undefined>
}

export interface PackageTrials {
  before(workspaces: readonly Workspace[]): Promise<TriedPackages>
  /** Whether these, published together, change which packages are installed. */
  changed(workspaces: readonly Workspace[]): Promise<boolean>
  /** Why what these change can't be installed, tried, or undefined. */
  refused(workspaces: readonly Workspace[]): Promise<string | undefined>
}

export function createPackageTrials(options: {
  db: Db
  schema: Pick<WorkspaceSchema, 'plan' | 'reconcile'>
  siteDir: string
  signal?: AbortSignal
}): PackageTrials {
  const { db, schema, siteDir, signal } = options
  const here = (folder: string) => packagesHere(join(siteDir, folder))

  const textsOf = async (list: readonly Workspace[]): Promise<FoldersAfter | undefined> => {
    const files = new WorkspaceFileRepository(db)
    let any = false
    for (const one of list)
      any ||= siteCodeIn((await files.changes(one.id, 'site/')).map((c) => c.path)).some(
        (path) => folderOf(path) !== undefined,
      )
    if (!any) return undefined
    await schema.reconcile()
    const plans: FileMergePlan[] = []
    for (const one of list) plans.push(await schema.plan(one.id, db, [...plans]))
    return packagesAfter(plans, here)
  }
  const refusedFor = async (after: FoldersAfter | undefined) => {
    for (const [folder, texts] of Object.entries(after ?? {})) {
      const why = await tryPackages({ siteDir, folder, texts, ...(signal ? { signal } : {}) })
      if (why) return folder ? `${folder}: ${why}` : why
    }
    return undefined
  }

  return {
    async before(list) {
      const texts = await textsOf(list)
      const holds = new Map<number, string>()
      if (texts) for (const { id } of list) holds.set(id, await workspaceHolds(db, id))
      return {
        changes: texts !== undefined,
        refused: async () => refusedFor(texts),
        async since(tx, workspace, plans) {
          // Planned again apart from those before it, to say whose a conflict is.
          if (list[plans.length - 1]?.id !== workspace) return undefined
          if (texts && holds.get(workspace) !== (await workspaceHolds(tx, workspace)))
            return TRIED_CHANGED
          if (plans.length < list.length) return undefined
          return JSON.stringify(packagesAfter(plans, here)) === JSON.stringify(texts)
            ? undefined
            : PACKAGES_CHANGED
        },
      }
    },
    changed: async (list) => (await textsOf(list)) !== undefined,
    refused: async (list) => refusedFor(await textsOf(list)),
  }
}
