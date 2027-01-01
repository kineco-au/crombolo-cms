/**
 * Who asks for a content operation, where, and the site it runs on: this folder's, opened by the
 * command line, or a hosted site's, which has its own open. An operation takes this and plain
 * input, throws a `CommandRefusal` and prints nothing. docs/development.md, "Content commands".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type {
  Actor,
  DocumentOperations,
  ElementOperations,
  MediaOperations,
} from '@crombolo/content'
import type { Db, Workspace } from '@crombolo/data'
import { needWorkspaceName, refuseWhereLocked, workspaceAsked } from '../command-place.ts'
import type { CromboloConfig } from '../config.ts'
import type { TriedOperations, UnopenedOperations } from '../node-operations.ts'

export interface CommandSite {
  db: Db
  config: CromboloConfig
  /** Whom the other servers are told a change came from. */
  by: string
  /** Opens a workspace of this name for whoever asks, or refuses. */
  openWorkspace(name: string): Promise<Workspace>
  /** Refused where whoever asks may open none; without it, anyone may. */
  mayOpenWorkspace?(): void
  /** What a workspace of this name is checked by before it is opened. */
  unopened(name: string): Promise<UnopenedOperations>
  /** What a dry run asks: each write is made and undone, refused as the write is. */
  tried(workspace?: Workspace): Promise<TriedOperations>
  documents(workspace?: Workspace): Promise<DocumentOperations>
  media(workspace?: Workspace): Promise<MediaOperations>
  library(workspace?: Workspace): Promise<ElementOperations>
}

export interface ContentAsked {
  /** Undefined for the command line itself, which may do anything. */
  person: Principal | undefined
  /** Whom a thing made is recorded as: the person, or the command line's own. */
  principal: Principal
  /** Whom a write is made as, asked for only when one is; it may refuse. */
  actor(): Actor
  /** The same for a Library item: no workflow covers one, so none is gone past. */
  libraryActor(): Actor
  /** The place: a workspace by its name or key; Main without one. */
  workspace?: string
  /** Whether one that no open workspace is named as is opened (story 1120). */
  opens?: boolean
  /** Set where it is asked of a hosted site, over the remote protocol. */
  hosted?: true
  withSite<T>(work: (site: CommandSite) => Promise<T>): Promise<T>
}

/** Where a request reads and writes: Main, or a workspace. */
export interface Place {
  /** Undefined in Main, and while the workspace is still to be opened, which reads as Main does. */
  readonly workspace: Workspace | undefined
  /** The workspace's name; null in Main. */
  readonly name: string | null
  /** The workspace, opened now if it is still to be; undefined in Main. */
  open(): Promise<Workspace | undefined>
  documents(): Promise<DocumentOperations>
  media(): Promise<MediaOperations>
  library(): Promise<ElementOperations>
  /** What a dry run asks in its place; it opens no workspace. */
  tried(): Promise<TriedOperations>
}

type Operation = (...args: unknown[]) => Promise<{ ok: boolean } | undefined>
const isDryRun = (value: unknown): value is { dryRun: boolean } =>
  typeof value === 'object' && value !== null && 'dryRun' in value

/**
 * A workspace's operations before it is opened: each write is checked first, and the workspace
 * opened only for one that passes. A dry run opens none.
 */
function openedByWriting<T extends object>(checks: T, opened: () => Promise<T>): T {
  return new Proxy(checks, {
    get(target, name) {
      const check = Reflect.get(target, name) as unknown
      if (typeof check !== 'function') return check
      return async (...args: unknown[]) => {
        const dry = args.map((arg) => (isDryRun(arg) ? { ...arg, dryRun: true } : arg))
        const checked = await (check as Operation).apply(target, dry)
        // What answers no result only asks, and opens nothing.
        if (!checked?.ok || args.some((arg) => isDryRun(arg) && arg.dryRun)) return checked
        const real = await opened()
        return (Reflect.get(real, name) as Operation).apply(real, args)
      }
    },
  })
}

/** The place asked for. One to be opened is opened by its first write (story 831). */
export async function placeOf(
  site: CommandSite,
  asked: ContentAsked,
  options: { reading?: boolean } = {},
): Promise<Place> {
  let toOpen: string | undefined
  let workspace =
    asked.workspace === undefined
      ? undefined
      : await workspaceAsked(
          site.db,
          asked.workspace,
          {
            person: asked.person,
            mayWrite: () => refuseWhereLocked(site.config),
            ...(asked.opens
              ? {
                  async open(name: string) {
                    needWorkspaceName(name)
                    site.mayOpenWorkspace?.()
                    toOpen = name
                    return { name } as Workspace
                  },
                }
              : {}),
          },
          options,
        )
  if (toOpen === undefined)
    return {
      workspace,
      name: workspace?.name ?? null,
      open: async () => workspace,
      documents: () => site.documents(workspace),
      media: () => site.media(workspace),
      library: () => site.library(workspace),
      tried: () => site.tried(workspace),
    }
  const name = toOpen
  workspace = undefined
  let opening: Promise<Workspace> | undefined
  const open = async () => {
    opening ??= site.openWorkspace(name)
    workspace = await opening
    return workspace
  }
  const checks = await site.unopened(name)
  return {
    get workspace() {
      return workspace
    },
    name,
    open,
    documents: async () =>
      openedByWriting(checks.documents, async () => site.documents(await open())),
    media: async () => openedByWriting(checks.media, async () => site.media(await open())),
    library: async () => openedByWriting(checks.library, async () => site.library(await open())),
    tried: async () => checks,
  }
}

const MAIN = 'main'

/** Whether the place asked for is a workspace, known without opening one. */
export const inWorkspace = (asked: Pick<ContentAsked, 'workspace'>): boolean =>
  asked.workspace !== undefined && asked.workspace.trim().toLowerCase() !== MAIN
