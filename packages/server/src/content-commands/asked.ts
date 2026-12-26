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
import { workspaceAsked } from '../command-place.ts'
import type { CromboloConfig } from '../config.ts'

export interface CommandSite {
  db: Db
  config: CromboloConfig
  /** Whom the other servers are told a change came from. */
  by: string
  /** Opens a workspace of this name for whoever asks, or refuses. */
  openWorkspace(name: string): Promise<Workspace>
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
  /** The place: a workspace by its name or key, opened if there is none; Main without one. */
  workspace?: string
  withSite<T>(work: (site: CommandSite) => Promise<T>): Promise<T>
}

/** The workspace asked for; undefined for Main. */
export const placeOf = async (
  site: CommandSite,
  asked: ContentAsked,
  options: { reading?: boolean } = {},
): Promise<Workspace | undefined> =>
  asked.workspace === undefined
    ? undefined
    : workspaceAsked(
        site.db,
        site.config,
        asked.workspace,
        { person: asked.person, open: site.openWorkspace },
        options,
      )

const MAIN = 'main'

/** Whether the place asked for is a workspace, known without opening one. */
export const inWorkspace = (asked: Pick<ContentAsked, 'workspace'>): boolean =>
  asked.workspace !== undefined && asked.workspace.trim().toLowerCase() !== MAIN
