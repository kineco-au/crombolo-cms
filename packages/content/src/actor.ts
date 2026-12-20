/**
 * Who a document write is for (story 170). Every operation is handed one, so what
 * it may do, whether approvals apply and whom the audit names never depend on how
 * the write was started. Authentication stays with the transport that made it.
 */
import type { GroupGrant, StartNodes } from '@crombolo/core'

/** A backoffice user, as far as a document write needs to know one. */
export interface ContentPrincipal {
  /** The user's key. */
  id: string
  name: string
  isAdmin: boolean
  /** Section manifest aliases, such as `Umb.Section.Content`. */
  allowedSections: readonly string[]
  hasAccessToAllLanguages: boolean
  languages: readonly string[]
  /** `element` is the Library's (story 635); a principal without it reaches the whole Library. */
  startNodes: { document: StartNodes; media: StartNodes; element?: StartNodes }
  groups: readonly GroupGrant[]
  /** Signed in by a token exchanged through a provider (story 364): never skips a workflow (367). */
  viaExchange?: { provider: string }
}

/** Where a write came from, for the audit log. */
export interface ActorOrigin {
  source: 'request' | 'cli' | 'job'
  ipAddress?: string | null
  forwardedFor?: string | null
  /**
   * The site's own code that made the change (story 298): `route POST /api/listings`,
   * `action contact.send`, `job imports.nightly`, `event Crombolo.ContentPublish <key>`.
   */
  via?: string
}

/**
 * Story 671: a write to Main asked to go ahead without the approval of the workflows covering
 * it, where they let a publisher skip them; the gate notes each workflow it skipped.
 */
export interface WithoutApproval {
  workflows: string[]
}

/** Story 671: the header a back-office write to Main carries to go ahead without approval. */
export const WITHOUT_APPROVAL_HEADER = 'crombolo-without-approval'

export type Actor =
  /**
   * A signed-in user: their permissions, start nodes, languages and approvals.
   * An administrator at the command line may say `skipApproval` (story 350).
   */
  | {
      kind: 'user'
      principal: ContentPrincipal
      origin: ActorOrigin
      skipApproval?: boolean
      withoutApproval?: WithoutApproval
    }
  /**
   * Someone at the command line on the box: no permission checks, since they hold
   * the database, but approvals apply unless they say `skipApproval`, which the
   * audit records.
   */
  | {
      kind: 'operator'
      name: string
      skipApproval?: boolean
      withoutApproval?: WithoutApproval
      origin: ActorOrigin
    }
  /**
   * The site acting on what was already decided — a schedule, an approved
   * request, a form's handler: no permission checks and no approval gate.
   */
  | {
      kind: 'system'
      name: string
      origin: ActorOrigin
      /** The person it acts for, when there is one: the approver of a request. */
      user?: { id: string; name: string }
      /** Said with what it did, in notifications and the audit: `approved through "Legal"`. */
      note?: string
      /** Story 414: the change whose schedule it carries out. */
      change?: { key: string; name: string | null }
      /** Story 413: the approval it carries out: the editor who asked, and the workflow. */
      approval?: { editorKey: string; workflow: string }
    }

/**
 * A signed-in member, acting through a server bundle (story 198): media
 * operations only, with the media permissions deciding what they may do. A
 * document operation never takes one, which `Actor` leaving it out enforces.
 */
export interface MemberActor {
  kind: 'member'
  member: { key: string; name: string; groups: readonly string[] }
  /** What they acted through, for the audit log: the bundle's name. */
  via?: string
  origin: ActorOrigin
}

/** Who a media write is for: anyone a document write may be for, or a member. */
export type MediaActor = Actor | MemberActor

export const memberActor = (
  member: MemberActor['member'],
  options: { via?: string } & Omit<ActorOrigin, 'source'> = {},
): MemberActor => {
  const { via, ...origin } = options
  return {
    kind: 'member',
    member: { key: member.key, name: member.name, groups: [...member.groups] },
    via,
    origin: { source: 'request', ...origin },
  }
}

export const userActor = (
  principal: ContentPrincipal,
  origin: Partial<ActorOrigin> = {},
  options: { skipApproval?: boolean; withoutApproval?: boolean } = {},
): Actor => ({
  kind: 'user',
  principal,
  origin: { source: 'request', ...origin },
  ...(options.skipApproval ? { skipApproval: true } : {}),
  ...(options.withoutApproval ? { withoutApproval: { workflows: [] } } : {}),
})

export const operatorActor = (
  name: string,
  options: { skipApproval?: boolean; withoutApproval?: boolean } = {},
): Actor => ({
  kind: 'operator',
  name,
  skipApproval: options.skipApproval,
  ...(options.withoutApproval ? { withoutApproval: { workflows: [] } } : {}),
  origin: { source: 'cli' },
})

export const systemActor = (
  name: string,
  options: {
    source?: ActorOrigin['source']
    user?: { id: string; name: string }
    note?: string
    change?: { key: string; name: string | null }
    approval?: { editorKey: string; workflow: string }
  } = {},
): Actor => ({
  kind: 'system',
  name,
  origin: { source: options.source ?? 'job' },
  user: options.user,
  note: options.note,
  ...(options.change ? { change: options.change } : {}),
  ...(options.approval ? { approval: options.approval } : {}),
})

/** The name an audit entry or a notification gives the actor. */
export const actorName = (actor: MediaActor): string =>
  actor.kind === 'user'
    ? actor.principal.name
    : actor.kind === 'system'
      ? (actor.user?.name ?? actor.name)
      : actor.kind === 'member'
        ? actor.member.name
        : actor.name

/** The user's key, when the actor is one; versions record it as their author. */
export const actorUserKey = (actor: MediaActor): string | null =>
  actor.kind === 'user'
    ? actor.principal.id
    : actor.kind === 'system'
      ? (actor.user?.id ?? null)
      : null

/** The member's key, when the actor is one. */
export const actorMemberKey = (actor: MediaActor): string | null =>
  actor.kind === 'member' ? actor.member.key : null

/** What the actor says alongside the change, if anything. */
export const actorNote = (actor: MediaActor): string | undefined =>
  actor.kind === 'system'
    ? actor.note
    : actor.origin.via
      ? `through ${viaWords(actor.origin.via)}`
      : undefined

/** `event <alias> <key>` as the audit log says it: without the key it is already about. */
const viaWords = (via: string): string => via.replace(/^(event \S+) [0-9a-f-]{36}$/i, '$1')
