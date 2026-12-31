/** Story 1220: what a publish asks of the packages it changes: `package-trial.ts` for these workspaces. */
import { existsSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import { type PublicBytes, readPublicLine } from '@crombolo/core'
import { type Db, type Workspace, WorkspaceFileRepository, workspaceHolds } from '@crombolo/data'
import {
  PACKAGES_CHANGED,
  packagesHere,
  TRIED_CHANGED,
  tarballsNamed,
  tryPackages,
} from './package-trial.ts'
import {
  codeWritten,
  type FoldersAfter,
  folderOf,
  packagesAfter,
  siteCodeIn,
} from './published-code.ts'
import type { FileMergePlan, WorkspaceSchema } from './workspace-schema.ts'

/** The packages a publish of some workspaces changes, as they stood before it. */
export interface TriedPackages {
  changes: boolean
  /** Why they can't be installed, tried. */
  refused(): Promise<string | undefined>
  /** Asked in the publish's transaction as each is planned: why it isn't what was tried. */
  since(tx: Db, workspace: number, plans: readonly FileMergePlan[]): Promise<string | undefined>
}

/** The folders of extensions with packages of their own that the site has. */
const extensionFolders = (siteDir: string): string[] => {
  const dir = join(siteDir, 'extensions')
  return existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? [`extensions/${entry.name}`] : [],
      )
    : []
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
  schema: Pick<WorkspaceSchema, 'plan' | 'reconcile' | 'publicBytes'>
  siteDir: string
  signal?: AbortSignal
}): PackageTrials {
  const { db, schema, siteDir, signal } = options
  const here = (folder: string) => packagesHere(join(siteDir, folder))

  /** The folders whose packages change, by what they are installed from or by a package kept in the site. */
  const foldersAfter = (plans: readonly FileMergePlan[]): FoldersAfter | undefined => {
    const changed = packagesAfter(plans, here)
    const writes = codeWritten(plans.map((plan) => plan.writes))
    const kept = [...writes.keys()].filter((path) => path.endsWith('.tgz'))
    if (kept.length === 0) return changed
    const more = ['', ...extensionFolders(siteDir)].flatMap((folder) => {
      if (changed && folder in changed) return []
      const texts = here(folder)
      const named = tarballsNamed(texts['package.json']).map((path) => posix.join(folder, path))
      return named.some((path) => kept.includes(path)) ? [[folder, texts] as const] : []
    })
    return more.length > 0 ? { ...changed, ...Object.fromEntries(more) } : changed
  }

  const place = async (line: string, target: string) =>
    (await schema.publicBytes()).place(readPublicLine(line) as PublicBytes, target)

  /** The packages as they would be, by folder, and the site's own code that is written with them. */
  const textsOf = async (
    list: readonly Workspace[],
  ): Promise<{ after: FoldersAfter; writes: Map<string, string | null> } | undefined> => {
    const files = new WorkspaceFileRepository(db)
    let any = false
    for (const one of list)
      any ||= siteCodeIn((await files.changes(one.id, 'site/')).map((c) => c.path)).some(
        (path) => folderOf(path) !== undefined || path.endsWith('.tgz'),
      )
    if (!any) return undefined
    await schema.reconcile()
    const plans: FileMergePlan[] = []
    for (const one of list) plans.push(await schema.plan(one.id, db, [...plans]))
    const after = foldersAfter(plans)
    return after && { after, writes: codeWritten(plans.map((plan) => plan.writes)) }
  }
  const refusedFor = async (found: Awaited<ReturnType<typeof textsOf>>) => {
    for (const [folder, texts] of Object.entries(found?.after ?? {})) {
      const why = await tryPackages({
        siteDir,
        folder,
        texts,
        writes: found?.writes ?? new Map(),
        place,
        ...(signal ? { signal } : {}),
      })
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
          return JSON.stringify(foldersAfter(plans)) === JSON.stringify(texts?.after)
            ? undefined
            : PACKAGES_CHANGED
        },
      }
    },
    changed: async (list) => (await textsOf(list)) !== undefined,
    refused: async (list) => refusedFor(await textsOf(list)),
  }
}
