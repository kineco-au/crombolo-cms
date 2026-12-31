/**
 * Every document write, once (story 170). The backoffice, the command line, the
 * scheduled job, approvals and a site's own code all call these, so a write follows
 * the same rules whoever starts it: the actor's permissions, the approval gate,
 * one transaction, redirect tracking, and one event for the transport to announce.
 *
 * The repository keeps the SQL, the locking and the publish rules that guard
 * every path (published ancestors, mandatory languages, filled mandatory fields).
 * What it does not decide — who may, and whether a page needs approval — is here.
 * docs/architecture.md, "Content writes".
 */

import type {
  DocumentAggregate,
  DocumentValidationError,
  DocumentValue,
  RollbackPlan,
} from '@crombolo/core'
import {
  DocumentPermissions,
  IdInUse,
  maySharedFields,
  normaliseUuid,
  ObjectTypes,
  reached,
  SystemNodes,
} from '@crombolo/core'
import {
  AccessPageError,
  AuditLog,
  appendCacheInstruction,
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  type BinnedWith,
  binnedBelow,
  type ContentKind,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  DomainRepository,
  InvalidParentError,
  isOfType,
  keptBelow,
  keptLimits,
  type NameTaken,
  NodeRepository,
  type NodeRow,
  type NotInto,
  nameTakenWords,
  nodePlaces,
  type PageAccess,
  type PageMarkers,
  PublicAccessRepository,
  PublishBlockedError,
  type PublishingPage,
  pageAccess,
  type RollbackScope,
  removedWith,
  type SetDomainsResult,
  StaleRevisionError,
  sql,
  UnknownLanguageError,
  UnknownPropertyError,
  WorkspaceRefusedError,
  WriteRejectedError,
} from '@crombolo/data'
import { mayOpenPage } from './access-pages.ts'
import type { Actor, ContentPrincipal } from './actor.ts'
import { branchKeys } from './bin-keys.ts'
import { duplicateBlockAlias } from './block-aliases.ts'
import { auditEntryFor, type DocumentEvent, type EventSink } from './events.ts'
import { type InBinAct, InBinError, inBinRefusal } from './in-bin.ts'
import {
  culturesSaved,
  type LanguageAct,
  languageRefusal,
  languagesAsked,
  savedInTheirs,
  sharedDenied,
} from './own-languages.ts'
import {
  deniedPropertyWrite,
  deniedPropertyWrites,
  environmentsApart,
  fieldsNamed,
  mayAt,
  mayUseCultures,
  rollbackRefusal,
  SHARED_REFUSAL,
  WRITE_VERBS,
  type WriteKind,
  writesEveryProperty,
} from './policy.ts'
import { type MadeChange, type RestoreAsChange, restoringAsks } from './restore-change.ts'
import { publishesNow, type ScheduleEntry, scheduleDid } from './schedule.ts'
import { typesAsPlaced } from './types-as-placed.ts'

/** A page as a save sends it. */
const sharedAlias = (twice: { property: string; alias: string }) =>
  `Two blocks in "${twice.property}" are called "${twice.alias}": give one another name.`

export interface DocumentInput {
  key: string
  contentTypeKey: string
  /** Taken and not kept (story 498). */
  componentKey?: string | null
  parentKey: string | null
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  /** Story 1010: the blueprint a new page starts from, whose rule on who may see it it keeps. */
  copyOf?: string
}

/** Why an operation did nothing: the transport turns `kind` into its own answer. */
export interface Refusal {
  ok: false
  kind:
    | 'notFound'
    | 'forbidden'
    | 'needsApproval'
    | 'invalid'
    | 'conflict'
    | 'blocked'
    | 'validation'
    /** The page changed after the copy the write was based on (412). */
    | 'stale'
    /** A user's write named no revision to check against (428). */
    | 'revisionRequired'
    /** Story 669: a workflow covers the page, so the change is made in a workspace (409). */
    | 'covered'
  status: number
  reason: string
  errors?: DocumentValidationError[]
  /** For `covered`: the workflow, and the page it covers. */
  covered?: CoveredBy
  /** Story 887: for one that named no language: those the person may name. */
  languages?: string[]
  /** The site can't be written to now: the same may be asked again later (story 962). */
  passing?: true
}

/** Story 669: a write to Main, as coverage reads it. */
export type CoveredWrite =
  | {
      key: string
      does: 'change' | 'publish' | 'unpublish' | 'move' | 'delete'
      /** A move's new parent, null for the top level. */
      to?: string | null
    }
  | { parentKey: string | null; contentTypeKey: string; name: string; does: 'make' }

/**
 * The workflow covering a write, and the page it is about; or, on a site where Main takes
 * changes only from a workspace, `workspaceOnly` in place of a workflow.
 */
export interface CoveredBy {
  workflow?: string
  /** Main takes changes only from a workspace (`CROMBOLO_MAIN_WORKSPACE_ONLY`): nothing is written to it directly. */
  workspaceOnly?: true
  page: string
  key: string | null
  /** Story 684: the kind the workflow covers, for an item that is not a page. */
  kind?: 'media' | 'library' | 'types' | 'settings'
  /** Story 671: whoever asked may make it without approval, every covering workflow letting them. */
  maySkip?: boolean
  /**
   * Story 672: where they may not, an administrator may still make it without approval, with
   * a reason.
   */
  mayOverride?: boolean
  /** Story 906: no workspace takes it, so there is none to offer: a member type (story 540). */
  mainOnly?: boolean
}

/**
 * Story 671: whether a write to Main may go ahead without approval: the workflows it skips, or
 * why it may not.
 */
export type SkipInMain = { workflows: string[] } | { refused: string }

/** Why every direct write is refused where Main takes changes only from a workspace. */
export const MAIN_MERGE_ONLY_WORDS =
  'Main takes changes only from a workspace: make this change in one.'

/** The workflow covering a write, and what it is about. */
export const coveredBy = (by: CoveredBy) => `${by.workflow} covers "${by.page}"`

/** Story 669: why a covered write is refused in Main. */
export const coveredWords = (by: CoveredBy) =>
  by.workspaceOnly ? MAIN_MERGE_ONLY_WORDS : `${coveredBy(by)}: make the change in a workspace.`

/** A write that went ahead, and anything it warns of (story 450). */
export type Done<T extends object = object> = {
  ok: true
  warnings?: string[]
  /** Story 739: the names it asked for that a page there has, each with the one given; said in `warnings`. */
  named?: NameTaken[]
} & T
export type Result<T extends object = object> = Done<T> | Refusal

/** Why each item of a selection cannot be written; any one of them stops the whole selection. */
export type Blocked = Array<{ key: string; reasons: string[] }>

/**
 * What a write over several items did: the items it changed (or, in a dry run,
 * would change) and those already as asked; or, refused, each item's reasons.
 */
export type SelectionResult =
  /** `queued`: a large branch handed to a background job, which writes it (story 246). */
  | Done<{ changed: string[]; unchanged: string[]; queued?: string }>
  | (Refusal & { blocked?: Blocked })

/**
 * The approval workflows' say over a write (story 028). `who` is the user, or
 * undefined for a local operator, who has no publishing rights of their own.
 */
export interface ApprovalsGate {
  publishRefusal(
    who: ContentPrincipal | undefined,
    key: string,
    action: 'publish' | 'unpublish',
  ): Promise<string | undefined>
  /** The same of several pages, by key; one that may go ahead is absent. */
  publishRefusals(
    who: ContentPrincipal | undefined,
    keys: readonly string[],
    action: 'publish' | 'unpublish',
  ): Promise<ReadonlyMap<string, string>>
  branchRefusal(who: ContentPrincipal | undefined, key: string): Promise<string | undefined>
  newPageRefusal(
    who: ContentPrincipal | undefined,
    parentKey: string | null,
    contentTypeKey: string,
  ): Promise<string | undefined>
}

/** Records redirects from the addresses a page had, once it has new ones. */
export interface RedirectTracking {
  /** The addresses of these pages and of those below them, as they are now. */
  capture(keys: readonly string[]): Promise<unknown>
  captureChildren(parentKey: string | null): Promise<unknown>
  /** Notes them in the transaction that moves them, until `commit` has recorded them. */
  keep(tx: Db, before: unknown): Promise<void>
  commit(before: unknown): Promise<void>
}

export interface DocumentOperationsOptions {
  db: Db
  repository?: DocumentRepositoryOptions
  events: EventSink
  approvals?: ApprovalsGate
  redirects?: RedirectTracking
  /**
   * Told after every committed change, for a cache held in this process. `addressesKept` for a
   * publish that left each page at the addresses it had.
   */
  onChange?(change?: { addressesKept: boolean }): void
  /**
   * After a page's hostnames were saved: a site that keeps `domains.ts` writes
   * them there too. Answers the file it wrote, if any.
   */
  afterDomains?(node: NodeRow, assignment: DomainAssignment): Promise<string | undefined>
  /**
   * Errors a value's intake throws that are the sender's to fix — an upload that
   * expired — as the reason to give; anything else not a rule is thrown on.
   */
  refusalReason?(error: unknown): string | undefined
  /**
   * Story 450: what an item of its type must pass to be saved, beyond its
   * properties' own rules, and what a save that passes warns of. A File's name
   * and body are checked here.
   */
  checkItem?(item: ItemCheck): Promise<ItemCheckResult | undefined>
  /**
   * Story 459: why these pages may not be moved, trashed or deleted, if they may not:
   * an installed extension's root, or a page above one.
   */
  protectedPage?(keys: readonly string[], action: ProtectedAction): Promise<string | undefined>
  /**
   * Story 665: in a workspace, whether a covering workflow approves this person publishing
   * (or scheduling) or taking down the page, which then needs Update rather than Publish or
   * Unpublish: nothing goes live until its approvers decide.
   */
  approvedHere?(
    principal: ContentPrincipal,
    key: string,
    act: 'publish' | 'unpublish',
  ): Promise<boolean>
  /**
   * Story 669: in Main, the workflow covering a write, if one does: a covered change is made
   * in a workspace and sent for approval, whoever makes it.
   */
  coveredBy?(writes: readonly CoveredWrite[]): Promise<CoveredBy | undefined>
  /**
   * Story 671: whether this person may make a covered write to Main without approval, each
   * covering workflow letting a publisher skip it; none for an operator.
   */
  skipInMain?(
    principal: ContentPrincipal | undefined,
    writes: readonly CoveredWrite[],
  ): Promise<SkipInMain>
  /**
   * Story 672: whether this person may make a covered write to Main without approval with this
   * reason, past every covering workflow; with no reason, whether it would be offered.
   */
  withoutApprovalInMain?(
    principal: ContentPrincipal | undefined,
    writes: readonly CoveredWrite[],
    reason?: string,
  ): Promise<SkipInMain>
  /**
   * Story 716: whether this person may keep a covered page's draft in Main, with their plain
   * *Save*: an administrator signed in for themselves.
   */
  draftInMain?(principal: ContentPrincipal): Promise<boolean>
  /**
   * Story 726: every check a write makes, and nothing written: a write a wrapped action makes
   * off the live site is checked as the real one is, then kept in the scratch store instead.
   * `undone` (story 1019): the write is made and undone, so that it is refused as the write is.
   */
  checkOnly?: boolean | 'undone'
  /** Story 1151: in Main, restoring makes a change of its own; absent, it is written at once. */
  restoring?: RestoreAsChange
  /**
   * Story 793: these write a page as published in the workspace: the publishing request's own,
   * merged at once. Any other workspace's publish is refused, its pages going live with it.
   */
  publishesHere?: boolean
}

/** Story 793: what a publish of a page in a workspace is answered. */
export const LIVE_WITH_WORKSPACE =
  "A workspace's pages go live when it is published. Save the page, or bring it back if it is taken down."

/** Story 793: what taking down a page made in the workspace is answered. */
export const MADE_IN_WORKSPACE =
  'This page is made in the workspace, so it goes live with it and can’t be taken down there. Delete it to leave it out.'

/** Story 788: what scheduling a page in a workspace is answered. */
export const SCHEDULE_THE_WORKSPACE =
  'A workspace goes live whole, so its pages are not scheduled on their own. Schedule the workspace instead.'
export const ITEM_SCHEDULE_THE_WORKSPACE =
  'A workspace goes live whole, so its Library items are not scheduled on their own. Schedule the workspace instead.'

/** Whether these times only keep or clear those already set, as one set before story 788 may be. Pure. */
export function onlyClears(
  entries: ReadonlyArray<{
    culture: string | null
    publishTime: Date | null
    unpublishTime: Date | null
  }>,
  set: ReadonlyArray<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }>,
): boolean {
  const same = (time: Date | null, was: string | null | undefined) =>
    time === null || (!!was && new Date(was).getTime() === time.getTime())
  return entries.every((entry) => {
    const was = set.find(
      (s) => (s.culture ?? '').toLowerCase() === (entry.culture ?? '').toLowerCase(),
    )
    return (
      same(entry.publishTime, was?.publishTime) && same(entry.unpublishTime, was?.unpublishTime)
    )
  })
}

/** The same of a Library item. */
export const ITEM_LIVE_WITH_WORKSPACE =
  "A workspace's Library items go live when it is published. Save it, or bring it back if it is taken down."
export const ITEM_MADE_IN_WORKSPACE =
  'This is made in the workspace, so it goes live with it and can’t be taken down there. Delete it to leave it out.'

/** What a protected page is refused. */
export type ProtectedAction = 'move' | 'trash' | 'delete'

/** An item as a save is about to write it. */
export interface ItemCheck {
  key: string
  contentTypeKey: string
  /** Where it is going; undefined for a save, which leaves it where it is. */
  parentKey: string | null | undefined
  name: string
  /** Every variant's name, the first being `name`. */
  names?: readonly string[]
  values: readonly DocumentValue[]
}

export interface ItemCheckResult {
  /** Why it is refused, as a whole. */
  refused?: string
  /** Why a property is refused, shown on the property. */
  errors?: DocumentValidationError[]
  warnings?: string[]
}

export interface DomainAssignment {
  defaultIsoCode: string | null
  domains: Array<{ domainName: string; isoCode: string }>
}

export interface PublicAccessInput {
  loginDocumentKey: string
  errorDocumentKey: string
  memberGroupNames: string[]
  memberUserNames: string[]
}

export type PublicAccessStatus =
  | 'ok'
  | 'covered'
  | 'in-bin'
  | 'content-not-found'
  | 'login-node-not-found'
  | 'error-node-not-found'
  | 'entry-not-found'
  | 'forbidden'

const NOT_FOUND = 'The document could not be found.'
const NOT_IN_BIN = 'The document is not in the recycle bin'
const STALE =
  'Someone else changed this page after you opened it. Your changes have not been saved; copy what you need, then reload the page to see theirs.'
const REVISION_REQUIRED =
  'Read the page first and send back the revision it came with (its ETag, as If-Match), so a newer change is not overwritten.'

/** What a write was based on (story 172). */
export interface Precondition {
  /** The page's revision when the copy being saved was read. */
  expectedRevision?: string
  /** The sender said to replace whatever is there (`If-Match: *`): checked by no revision. */
  overwrite?: boolean
}

const refuse = (kind: Refusal['kind'], status: number, reason: string): Refusal => ({
  ok: false,
  kind,
  status,
  reason,
})

/** Where a write that only checks stops: every check passed, and nothing is written. */
class CheckedOnly extends Error {}

/** Where a delete from the recycle bin stops, as it isn't there. */
class NotInBin extends Error {}

/** Where a publish stops until the addresses of these pages, which it could change, are read. */
class AddressesMove extends Error {
  constructor(readonly keys: readonly string[]) {
    super('These pages may take another address.')
  }
}

/** A write the repository refused as a rule, as a refusal; anything else is thrown on. */
function refusalFrom(error: unknown, extra?: (error: unknown) => string | undefined): Refusal {
  if (error instanceof CheckedOnly) return { ok: true } as never
  if (error instanceof NotInBin) return refuse('invalid', 400, NOT_IN_BIN)
  if (error instanceof InBinError) return refuse('conflict', 409, error.message)
  if (error instanceof WriteRejectedError)
    return { ...refuse('conflict', 409, error.message), passing: true }
  if (error instanceof InvalidParentError || error instanceof IdInUse)
    return refuse('invalid', 400, error.message)
  if (error instanceof PublishBlockedError)
    return {
      ...refuse('blocked', 400, error.message),
      ...(error.errors.length > 0 ? { errors: error.errors } : {}),
    }
  if (error instanceof StaleRevisionError) return refuse('stale', 412, STALE)
  if (error instanceof WorkspaceRefusedError) return refuse('conflict', 409, error.message)
  if (error instanceof UnknownPropertyError || error instanceof UnknownLanguageError)
    return refuse('invalid', 400, error.message)
  const reason = extra?.(error)
  if (reason) return refuse('invalid', 400, reason)
  throw error
}

const NOT_INTO: Record<NotInto, string> = {
  'below-itself': 'A document cannot be moved below itself.',
  'in-bin': 'A document cannot be moved into the recycle bin.',
  'holds-none': 'A document cannot be moved into that.',
}

export type DocumentOperations = ReturnType<typeof createDocumentOperations>

export function createDocumentOperations(options: DocumentOperationsOptions) {
  const { db, events } = options
  const repo = new DocumentRepository(db, options.repository)
  /** Set for a workspace's operations (story 375): nothing they write reaches Main. */
  const workspace = options.repository?.workspace
  /** Story 793: why a publish, or the take-down of a page made here, is refused in a workspace. */
  const whole = workspace !== undefined && !options.publishesHere && !options.checkOnly
  const wholeRefusal = async (key: string | null, act: 'publish' | 'unpublish') => {
    if (!whole) return undefined
    if (act === 'publish') return refuse('conflict', 409, LIVE_WITH_WORKSPACE)
    return key && (await repo.workspaceLiveness(key))?.made
      ? refuse('conflict', 409, MADE_IN_WORKSPACE)
      : undefined
  }
  /** Story 788: a workspace's pages have no times of their own; one set before that can be cleared. */
  const timeRefusal = async (key: string, entries: readonly ScheduleEntry[]) =>
    whole && !onlyClears(entries, await repo.scheduleEntries(key))
      ? refuse('conflict', 409, SCHEDULE_THE_WORKSPACE)
      : undefined
  // Story 436: a key the workspace holds its own of answers its own.
  const nodes = new NodeRepository(db, { workspace })
  const types = typesAsPlaced(db, repo.kind === 'media' ? 'media' : 'document', workspace)
  const changed = () => options.onChange?.()

  /**
   * Runs a publish, with the addresses it moves redirected. The published cache is asked for them
   * only where one could change (story 945): `ask`, first thing in its transaction, stops it
   * there, and it runs again once they are read. `settle` says it is done, and redirects them.
   */
  const publishing = async <T>(
    pages: (tx: DocumentRepository) => Promise<PublishingPage[]> | PublishingPage[],
    cultures: readonly string[] | null,
    run: (ask: (tx: DocumentRepository, txDb: Db) => Promise<void>) => Promise<T>,
  ): Promise<{ done: T; settle(): Promise<void> }> => {
    const { redirects } = options
    let addressesKept = false
    const ask = async (tx: DocumentRepository) => {
      if (!redirects) return
      const { moves, arrives } = await tx.addressChanges(await pages(tx), cultures)
      if (moves.length > 0) throw new AddressesMove(moves)
      addressesKept = !arrives
    }
    const answer = (done: T, before?: unknown) => ({
      done,
      settle: async () => {
        options.onChange?.({ addressesKept })
        if (before !== undefined) await redirects?.commit(before)
      },
    })
    try {
      return answer(await run(ask))
    } catch (error) {
      if (!(error instanceof AddressesMove)) throw error
      const before = await redirects?.capture(error.keys)
      return answer(await run(async (_, txDb) => redirects?.keep(txDb, before)), before)
    }
  }

  /** Why the first of these in the recycle bin is left as it is (story 1150). */
  const inBinWords = async (
    actor: Actor,
    keys: readonly string[],
    act?: InBinAct,
    on: DocumentRepository = repo,
    onDb: Db = db,
  ): Promise<string | undefined> => {
    if (repo.kind === 'blueprint' || keys.length === 0) return undefined
    const byKey = new Map((await on.nodes.byKeys(keys)).map((node) => [node.key, node]))
    const found = keys.flatMap((key) => byKey.get(normaliseUuid(key)) ?? [])
    return inBinRefusal(on, found, mayOpenPage(onDb, actor, workspace), act)
  }
  const binRefusal = async (actor: Actor, keys: readonly string[], act?: InBinAct) => {
    const why = await inBinWords(actor, keys, act)
    return why ? refuse('conflict', 409, why) : undefined
  }
  /** The same, asked again under the lock. */
  const assertOut = async (
    tx: DocumentRepository,
    txDb: Db,
    actor: Actor,
    keys: readonly string[],
    act?: InBinAct,
  ): Promise<void> => {
    const why = await inBinWords(actor, keys, act, tx, txDb)
    if (why) throw new InBinError(why)
  }

  /**
   * Writes and records in one transaction (story 171): the change, its audit
   * entry and what it announces commit together or not at all. What only a
   * running server does follows the commit.
   */
  const commit = async <T>(
    actor: Actor,
    write: (tx: DocumentRepository, txDb: Db) => Promise<T>,
    announce: (result: T) => readonly DocumentEvent[],
    /** The pages it writes, read first: what they served cannot be read after (story 594). */
    writes: readonly string[] = [],
    /** Those that must not be in the recycle bin by now: those it writes, unless it says. */
    out: readonly string[] = writes,
  ): Promise<T> => {
    if (options.checkOnly === true) throw new CheckedOnly()
    const recorded: DocumentEvent[] = []
    const result = await repo.atomically(async (tx, txDb) => {
      await assertNodeMayWrite(txDb, options.repository?.nodeState ?? BASELINE_NODE_STATE)
      await assertOut(tx, txDb, actor, out)
      const stood = new Map<string, PageMarkers>()
      if (workspace === undefined)
        for (const key of writes) {
          const markers = await tx.eventMarkers(key)
          if (markers) stood.set(normaliseUuid(key), markers)
        }
      const written = await write(tx, txDb)
      if (options.checkOnly) throw new CheckedOnly()
      for (const said of announce(written)) {
        const before = 'key' in said ? stood.get(normaliseUuid(said.key)) : undefined
        const event = before ? { ...said, stood: before } : said
        await events.record(txDb, event, actor)
        recorded.push(event)
      }
      await reached('content:written')
      return written
    })
    for (const event of recorded) events.afterCommit?.(event, actor)
    return result
  }

  /** The version author: the user's row, when the actor is one. */
  const userIdOf = async (actor: Actor): Promise<number | undefined> => {
    if (actor.kind !== 'user') return undefined
    const rows = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', actor.principal.id)
      .execute()
    return rows[0] ? Number(rows[0].id) : undefined
  }

  /** A document's place: its ancestors' keys then its own, root first. */
  const placeOf = async (
    key: string,
    /** Where the workspace has moved it, and not where Main has it. */
    moved = false,
  ): Promise<{ node: NodeRow; chain: string[]; trashed: boolean } | undefined> => {
    const node = await nodes.byKey(key)
    if (!node || !repo.sees(node)) return undefined
    const place = (await nodePlaces(db, [node], moved ? workspace : undefined)).get(node.id)
    return place && { node, ...place }
  }

  /**
   * Whether the actor may do `kind` at `key` (or the root, or the bin). Only a
   * user is checked: an operator holds the database and the system acts on what
   * was already decided. A page that does not exist is not refused here: the
   * operation answers that it is not found.
   */
  const permits = async (
    actor: Actor,
    kind: WriteKind,
    key: string | 'root' | 'bin',
  ): Promise<boolean> => {
    // A member acts on media only (story 198); the type says so, and this holds without it.
    if ((actor as { kind: string }).kind === 'member') return false
    if (actor.kind !== 'user') return true
    if (key === 'root' || key === 'bin') return mayAt(actor.principal, WRITE_VERBS[kind], key)
    // Story 890: in a workspace, where Main has it and where the workspace does.
    for (const moved of workspace === undefined ? [false] : [false, true]) {
      const place = await placeOf(key, moved)
      if (!place) return true
      if (mayAt(actor.principal, WRITE_VERBS[kind], place.chain, place.trashed)) continue
      const approved =
        (kind === 'publish' || kind === 'unpublish') &&
        options.approvedHere !== undefined &&
        mayAt(actor.principal, WRITE_VERBS.save, place.chain, place.trashed) &&
        (await options.approvedHere(actor.principal, key, kind))
      if (!approved) return false
    }
    return true
  }

  /** How many pages below one this actor may not read or copy (story 990). */
  const notTheirsToCopy = async (actor: Actor, key: string): Promise<number> => {
    if (actor.kind !== 'user') return 0
    let count = 0
    for (const { key: each, chain, trashed } of await repo.placesToCopy(key)) {
      const asked = [...WRITE_VERBS.copy, DocumentPermissions.Read]
      const theirs =
        mayAt(actor.principal, asked, chain, trashed) &&
        (workspace === undefined || (await permits(actor, 'copy', each)))
      if (!theirs) count++
    }
    return count
  }

  /** Story 816: pages that may not go or come back, naming those this actor may open. */
  const accessRefusal = async (error: AccessPageError, actor: Actor): Promise<Refusal> =>
    refuse('conflict', 409, await error.said(mayOpenPage(db, actor, workspace)))
  /** The refusal of `keys` going or coming as one, as things stand, before anything is written. */
  const accessRefusalOf = async (
    actor: Actor,
    act: 'trash' | 'delete' | 'restore',
    keys: readonly string[],
  ): Promise<Refusal | undefined> => {
    try {
      await repo.assertAccess(act, keys)
      return undefined
    } catch (error) {
      if (error instanceof AccessPageError) return accessRefusal(error, actor)
      throw error
    }
  }
  /** A write that takes pages out or brings them back, its refusal given in words. */
  const heldByAccess = async <T>(actor: Actor, write: () => Promise<T>): Promise<T | Refusal> => {
    try {
      return await write()
    } catch (error) {
      if (error instanceof AccessPageError) return accessRefusal(error, actor)
      return refusalFrom(error, options.refusalReason)
    }
  }

  const forbidden = () => refuse('forbidden', 403, 'You may not do that to this page.')
  /** A user replaces a draft only from a copy whose revision is checked; the site acts on the head. */
  const revisionRefusal = (actor: Actor, precondition: Precondition): Refusal | undefined =>
    actor.kind === 'user' && precondition.expectedRevision === undefined && !precondition.overwrite
      ? refuse('revisionRequired', 428, REVISION_REQUIRED)
      : undefined

  /** Whether the actor may work in these languages; only a user is limited to some. */
  const languagesAllowed = (actor: Actor, cultures: readonly string[] | null) =>
    actor.kind !== 'user' || !cultures || mayUseCultures(actor.principal, cultures)

  /** Why an act that names a language the site lacks is refused (story 897). */
  const languageLacking = async (
    cultures: readonly string[] | null,
    schedules: readonly ScheduleEntry[] = [],
  ): Promise<Refusal | undefined> => {
    const lacking = await repo.cultureLacking([
      ...(cultures ?? []),
      ...schedules.map((s) => s.culture),
    ])
    return lacking && refuse('invalid', 400, lacking.message)
  }

  /**
   * Why an act that takes languages live or down is refused: it names one the site lacks, or
   * (story 887) reaches one the actor may not work in, named or not, on any of these pages.
   */
  const languagesRefused = async (
    actor: Actor,
    keys: readonly string[],
    act: LanguageAct,
    cultures: readonly string[] | null,
    schedules: readonly ScheduleEntry[] = [],
  ): Promise<Refusal | undefined> => {
    const lacking = await languageLacking(cultures, schedules)
    if (lacking) return lacking
    if (actor.kind !== 'user' || actor.principal.hasAccessToAllLanguages) return undefined
    const asked = languagesAsked(act, cultures, schedules)
    for (const key of keys) {
      const name = (await nodes.byKey(key))?.text ?? key
      const item = { name, ...(await repo.languagesOf(key)) }
      const refused = languageRefusal(actor.principal, item, asked)
      if (refused)
        return refused.reason
          ? {
              ...refuse('forbidden', 403, refused.reason),
              ...(refused.languages ? { languages: refused.languages } : {}),
            }
          : forbidden()
    }
    return undefined
  }

  /** A page being made, as coverage reads it. */
  const made = (input: DocumentInput): CoveredWrite => ({
    parentKey: input.parentKey,
    contentTypeKey: input.contentTypeKey,
    name: input.variants[0]?.name ?? 'This page',
    does: 'make',
  })

  /**
   * The approval gate, as the actor meets it; `skip` for the system and an operator who chose
   * to, and (story 672) an administrator the covered check let past every workflow, with a reason.
   */
  const gateFor = (actor: Actor): { skip: boolean; who: ContentPrincipal | undefined } => {
    if (actor.kind === 'user')
      return {
        skip:
          (actor.skipApproval === true &&
            actor.principal.isAdmin &&
            actor.principal.viaExchange === undefined) ||
          (actor.withoutApproval?.reason !== undefined &&
            actor.withoutApproval.workflows.length > 0),
        who: actor.principal,
      }
    if (actor.kind === 'operator') return { skip: actor.skipApproval === true, who: undefined }
    return { skip: true, who: undefined }
  }
  const needsApproval = (reason: string) => refuse('needsApproval', 400, reason)

  /**
   * Story 669: the one refusal of a covered write to Main, for a person and the command line
   * alike, administrators included. The site itself acts on what was already decided.
   */
  const coveredRefusal = async (
    actor: Actor,
    ...writes: CoveredWrite[]
  ): Promise<Refusal | undefined> => {
    if (workspace !== undefined || !options.coveredBy) return undefined
    if (actor.kind !== 'user' && actor.kind !== 'operator') return undefined
    const by = writes.length > 0 ? await options.coveredBy(writes) : undefined
    if (!by) return undefined
    // Main takes changes only from a workspace: no skip or reason gets a write past it.
    if (by.workspaceOnly) return { ...refuse('covered', 409, coveredWords(by)), covered: by }
    const principal = actor.kind === 'user' ? actor.principal : undefined
    const without = actor.withoutApproval
    // Story 672: an administrator, with a reason, past every covering workflow.
    if (without?.reason !== undefined) {
      const over = await options.withoutApprovalInMain?.(principal, writes, without.reason)
      if (over && 'workflows' in over) {
        for (const name of over.workflows)
          if (!without.workflows.includes(name)) without.workflows.push(name)
        return undefined
      }
      return {
        ...refuse('covered', 409, over && 'refused' in over ? over.refused : coveredWords(by)),
        covered: by,
      }
    }
    // Story 671: a publisher the workflows let skip them may, when they ask.
    const skip = await options.skipInMain?.(principal, writes)
    if (without && skip && 'workflows' in skip) {
      for (const name of skip.workflows)
        if (!without.workflows.includes(name)) without.workflows.push(name)
      return undefined
    }
    if (without)
      return {
        ...refuse('covered', 409, skip && 'refused' in skip ? skip.refused : coveredWords(by)),
        covered: by,
      }
    const maySkip = skip !== undefined && 'workflows' in skip
    const override = maySkip ? undefined : await options.withoutApprovalInMain?.(principal, writes)
    const mayOverride = override !== undefined && 'workflows' in override
    return {
      ...refuse('covered', 409, coveredWords(by)),
      covered: { ...by, ...(maySkip ? { maySkip } : {}), ...(mayOverride ? { mayOverride } : {}) },
    }
  }

  /**
   * Story 716: an administrator's plain *Save* of a covered page in Main keeps its draft there,
   * noting the workflow it went past; anything else meets the covered refusal.
   */
  const draftOrCovered = async (actor: Actor, write: CoveredWrite) => {
    const draft = actor.kind === 'user' ? actor.draftInMain : undefined
    if (draft && actor.kind === 'user' && workspace === undefined && options.coveredBy) {
      const by = await options.coveredBy([write])
      if (!by) return undefined
      if (!by.workspaceOnly && by.workflow && (await options.draftInMain?.(actor.principal))) {
        if (!draft.workflows.includes(by.workflow)) draft.workflows.push(by.workflow)
        return undefined
      }
    }
    return coveredRefusal(actor, write)
  }

  /** A user may not change a property their groups only read (story 088). */
  const propertyRefusal = async (
    actor: Actor,
    properties: Array<{ alias: string; key: string; name: string }> | undefined,
    before: readonly DocumentValue[],
    after: readonly DocumentValue[],
  ): Promise<Refusal | undefined> => {
    if (actor.kind !== 'user' || !properties || writesEveryProperty(actor.principal))
      return undefined
    const denied = deniedPropertyWrite(actor.principal, properties, before, after)
    return denied
      ? refuse('forbidden', 403, `You may not change "${denied.name}" (${denied.alias}).`)
      : undefined
  }

  /** A user whose groups do not change what every language shares leaves it as it is (story 277). */
  const sharedRefusal = async (
    actor: Actor,
    existing: DocumentAggregate,
    after: readonly DocumentValue[],
  ): Promise<Refusal | undefined> => {
    const denied = await sharedDenied(repo, actor, existing.key, existing, after)
    if (denied === 'words') return forbidden()
    return denied
      ? refuse('forbidden', 403, `You may not change "${denied.field}": every language shares it.`)
      : undefined
  }
  /** Why a restore that changes fields with a permission of their own is refused, naming them (story 991). */
  const restoreRefusal = async (
    actor: Actor,
    key: string,
    versionId: string,
    scope: RollbackScope,
  ): Promise<Refusal | undefined> => {
    if (actor.kind !== 'user' || writesEveryProperty(actor.principal)) return undefined
    const { before, after } = await repo.rollbackValues(versionId, scope)
    const denied = deniedPropertyWrites(
      actor.principal,
      (await repo.propertyTypeKeys(key)) ?? [],
      environmentsApart(before),
      environmentsApart(after),
    )
    if (denied.length === 0) return undefined
    return refuse(
      'forbidden',
      403,
      `You may not change ${fieldsNamed(denied)}. Restore the other fields without ${denied.length === 1 ? 'it' : 'them'}.`,
    )
  }

  /** Whether a restore writes what every language shares, for a user who may not. */
  const sharedRestore = (
    actor: Actor,
    plan: RollbackPlan | undefined,
    document: Pick<DocumentAggregate, 'variants'>,
  ) =>
    actor.kind === 'user' &&
    plan?.shared === true &&
    document.variants.some((variant) => variant.culture) &&
    !maySharedFields(actor.principal.groups)

  /** The properties a page of this type has, compositions included, for the property check. */
  const propertiesOfType = async (contentTypeKey: string) => {
    const type = await nodes.byKey(contentTypeKey)
    if (!type) return undefined
    const rows = await db.q
      .withRecursive('ancestry(id)', (qb) =>
        qb
          .selectNoFrom(sql<number>`${type.id}`.as('id'))
          .union(
            qb
              .selectFrom('content_type_composition as c')
              .innerJoin('ancestry as a', 'a.id', 'c.child_content_type_id')
              .select('c.parent_content_type_id as id'),
          ),
      )
      .selectFrom('property_type as p')
      .select(['p.alias', 'p.unique_id', 'p.name'])
      .where('p.content_type_id', 'in', (eb) => eb.selectFrom('ancestry').select('id'))
      .where('p.retired_at', 'is', null)
      .execute()
    return rows.map((row) => ({
      alias: String(row.alias),
      key: normaliseUuid(String(row.unique_id)),
      name: String(row.name),
    }))
  }

  /** Where a page of this type may go; the system acts on what was already decided. */
  const placement = async (actor: Actor, typeKey: string, parentKey: string | null) =>
    actor.kind === 'system' || repo.kind === 'blueprint'
      ? undefined
      : (await types()).placementRefusal(typeKey, parentKey)
  const typeOf = async (key: string): Promise<string | undefined> => {
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('node as t', 't.id', 'c.content_type_id')
      .select('t.unique_id')
      .where('n.unique_id', '=', normaliseUuid(key))
      .execute()
    return rows[0] ? normaliseUuid(String(rows[0].unique_id)) : undefined
  }
  const misplacedAt = async (actor: Actor, key: string, parentKey: string | null) => {
    const type = await typeOf(key)
    return type ? placement(actor, type, parentKey) : undefined
  }

  /** The selection's pages, each once, or the refusal for one that is not a page. */
  const pagesFor = async (keys: readonly string[]): Promise<NodeRow[] | Refusal> => {
    const out: NodeRow[] = []
    for (const key of keys) {
      const node = await nodes.byKey(key)
      if (!node || !repo.sees(node)) return refuse('notFound', 404, NOT_FOUND)
      if (!out.some((seen) => seen.id === node.id)) out.push(node)
    }
    return out
  }

  /** Story 459: the refusal for a selection holding a page that may not go, if it holds one. */
  const protectedRefusal = async (
    found: readonly NodeRow[],
    action: ProtectedAction,
  ): Promise<Refusal | undefined> => {
    if (!options.protectedPage || found.length === 0) return undefined
    const reason = await options.protectedPage(
      found.map((node) => node.key),
      action,
    )
    return reason ? refuse('conflict', 409, reason) : undefined
  }

  /** The pages of a selection the actor may not `kind`, as one refusal naming each. */
  const deniedOf = async (
    actor: Actor,
    kind: WriteKind,
    found: readonly NodeRow[],
  ): Promise<(Refusal & { blocked: Blocked }) | undefined> => {
    const blocked: Blocked = []
    for (const node of found)
      if (!(await permits(actor, kind, node.key)))
        blocked.push({ key: node.key, reasons: ['You may not do that to this page.'] })
    if (blocked.length === 0) return undefined
    return {
      ...refuse(
        'forbidden',
        403,
        found.length === 1
          ? 'You may not do that to this page.'
          : `You may not change ${blocked.length} of ${found.length} page(s), so nothing was changed.`,
      ),
      blocked,
    }
  }

  /**
   * Moves pages under `targetKey` (null: the top level) in one transaction,
   * every one checked first; one already there is unchanged.
   */
  const moveMany = async (
    actor: Actor,
    keys: readonly string[],
    targetKey: string | null,
    many: { dryRun?: boolean } = {},
  ): Promise<SelectionResult> => {
    const found = await pagesFor(keys)
    if (!Array.isArray(found)) return found
    const guarded = await protectedRefusal(found, 'move')
    if (guarded) return guarded
    const target = targetKey ? await nodes.byKey(targetKey) : undefined
    if (targetKey && (!target || !repo.sees(target)))
      return refuse('notFound', 404, 'The document or target could not be found.')
    const denied = await deniedOf(actor, 'move', found)
    if (denied) return denied
    if (!(await permits(actor, 'intoTarget', targetKey ?? 'root'))) return forbidden()
    const binned = await binRefusal(
      actor,
      found.map((node) => node.key),
    )
    if (binned) return binned
    const covered = await coveredRefusal(
      actor,
      ...found.map((node) => ({ key: node.key, does: 'move' as const, to: targetKey })),
    )
    if (covered) return covered
    const blocked: Blocked = []
    for (const node of found) {
      const reasons: string[] = []
      const why = target && (await repo.whyNotInto(target, node))
      if (why) reasons.push(NOT_INTO[why])
      const misplaced = await misplacedAt(actor, node.key, targetKey)
      if (misplaced) reasons.push(misplaced)
      if (reasons.length > 0) blocked.push({ key: node.key, reasons })
    }
    if (blocked.length > 0)
      return {
        ...refuse(
          'invalid',
          400,
          found.length === 1
            ? (blocked[0]?.reasons[0] as string)
            : `${blocked.length} of ${found.length} page(s) cannot be moved there, so nothing was moved.`,
        ),
        blocked,
      }
    const parentId = target?.id ?? SystemNodes.Root
    const waiting = await repo.waitingToMove(found.map((node) => node.id))
    const stays = (node: NodeRow) => node.parentId === parentId && !waiting.has(node.id)
    const writes = found.filter((node) => !stays(node))
    const unchanged = found.filter(stays).map((node) => node.key)
    if (many.dryRun || writes.length === 0)
      return { ok: true, changed: writes.map((node) => node.key), unchanged }
    try {
      const before = await options.redirects?.capture(writes.map((node) => node.key))
      // Story 411: where each was, for its change to carry the move.
      const from = new Map<
        string,
        {
          parentKey: string | null
          trashed: boolean
          sortOrder: number
          binnedFrom?: string | null | undefined
        }
      >()
      for (const node of writes)
        from.set(node.key, {
          parentKey:
            node.parentId === SystemNodes.Root
              ? null
              : ((await nodes.byId(node.parentId))?.key ?? null),
          trashed: node.trashed,
          sortOrder: node.sortOrder,
          ...(node.trashed ? { binnedFrom: await repo.binnedFrom(node.key) } : {}),
        })
      const names = naming()
      const userId = await userIdOf(actor)
      // A name it takes there goes live with it, for whoever may publish it.
      const publishes = new Set<string>()
      const gate = gateFor(actor)
      for (const node of writes)
        if (
          repo.kind === 'document' &&
          (await permits(actor, 'publish', node.key)) &&
          (gate.skip || !(await options.approvals?.publishRefusal(gate.who, node.key, 'publish')))
        )
          publishes.add(node.key)
      const done = await commit(
        actor,
        names.by(async (tx, txDb) => {
          const out: string[] = []
          await options.redirects?.keep(txDb, before)
          for (const { key } of writes) {
            const placed = { userId, publishName: publishes.has(key), accessChecked: true }
            if ((await tx.move(key, targetKey, placed)) === 'moved') out.push(key)
          }
          return out
        }),
        (moved) =>
          moved.map((key): DocumentEvent => {
            const was = from.get(key)
            return was ? { type: 'moved', key, from: was } : { type: 'moved', key }
          }),
        writes.map((node) => node.key),
      )
      changed()
      await options.redirects?.commit(before)
      return { ok: true, changed: done, unchanged, ...names.answer() }
    } catch (error) {
      if (error instanceof AccessPageError) return accessRefusal(error, actor)
      return refusalFrom(error, options.refusalReason)
    }
  }

  /** The keys of a parent's children in their order (story 411): what a reorder changes. */
  const childOrder = async (parentKey: string | null): Promise<string[]> =>
    (await repo.children(parentKey, 0, 10_000)).items.map((n) => normaliseUuid(n.key))

  /**
   * Moves pages to the recycle bin in one transaction, every one checked first.
   * One already there is unchanged; one below another in the selection goes
   * with it.
   */
  const trashMany = async (
    actor: Actor,
    keys: readonly string[],
    many: { dryRun?: boolean } = {},
  ): Promise<SelectionResult> => {
    const found = await pagesFor(keys)
    if (!Array.isArray(found)) return found
    const places = await repo.placesOf(found)
    const there = (node: NodeRow) => places.get(node.id)?.binned === true
    const guarded = await protectedRefusal(
      found.filter((node) => !there(node)),
      'trash',
    )
    if (guarded) return guarded
    const denied = await deniedOf(actor, 'trash', found)
    if (denied) return denied
    // What Main binned is not a workspace's to bin; what is there already is unchanged.
    const mains = found.filter((node) => there(node) && !places.get(node.id)?.binnedHere)
    const binned =
      workspace === undefined
        ? undefined
        : await binRefusal(
            actor,
            mains.map((node) => node.key),
          )
    if (binned) return binned
    const refused = await coveredRefusal(
      actor,
      ...found
        .filter((node) => !there(node))
        .map((node) => ({ key: node.key, does: 'delete' as const })),
    )
    if (refused) return refused
    const below = (node: NodeRow) =>
      found.some((other) => other.id !== node.id && places.get(node.id)?.ids.includes(other.id))
    const writes = found.filter((node) => !there(node) && !below(node))
    const changedKeys = found.filter((node) => !there(node)).map((node) => node.key)
    const unchanged = found.filter(there).map((node) => node.key)
    const going = writes.map((node) => node.key)
    if (many.dryRun || options.checkOnly || writes.length === 0)
      return (
        (await accessRefusalOf(actor, 'trash', going)) ?? {
          ok: true,
          changed: changedKeys,
          unchanged,
        }
      )
    const kept = new Map<string, BinnedWith[]>()
    const orders = new Map<string, number>()
    const trashed = await heldByAccess(actor, () =>
      commit(
        actor,
        async (tx, txDb) => {
          const out: string[] = []
          const now = await tx.nodes.byKeys(going)
          const at = await tx.placesOf(now)
          const since = new Set(now.filter((node) => at.get(node.id)?.binned).map((n) => n.key))
          const left = going.filter((key) => !since.has(normaliseUuid(key)))
          await tx.assertAccess('trash', left)
          if (workspace === undefined)
            for (const node of now) {
              if (since.has(node.key)) continue
              kept.set(node.key, await binnedBelow(txDb, tx, node))
              orders.set(node.key, node.sortOrder)
            }
          for (const key of left)
            if (await tx.moveToRecycleBin(key, { accessChecked: true })) out.push(key)
          return out
        },
        (done) =>
          done.map((key): DocumentEvent => {
            const below = kept.get(key) ?? []
            const sortOrder = orders.get(key)
            return {
              type: 'trashed',
              key,
              ...(below.length > 0 ? { below } : {}),
              ...(sortOrder === undefined ? {} : { sortOrder }),
            }
          }),
        going,
        [],
      ),
    )
    if (isRefusal(trashed)) return trashed
    changed()
    return { ok: true, changed: changedKeys, unchanged }
  }

  /** Pages deleted for good as one removal: a page and its sign-in page may go together. */
  const deleteTogether = async (tx: DocumentRepository, going: readonly NodeRow[]) => {
    const gone: Array<{ key: string; name: string | null }> = []
    const keys = going.map((node) => node.key)
    await tx.assertAccess('delete', keys)
    await tx.keepDeleted(keys)
    await tx.dropAccess(keys)
    for (const node of going)
      if (await tx.delete(node.key, { accessChecked: true, kept: true }))
        gone.push({ key: node.key, name: node.text ?? null })
    return gone
  }

  const validationRefusal = (errors: DocumentValidationError[]): Refusal => ({
    ...refuse('validation', 400, 'One or more properties did not pass validation'),
    errors,
  })

  /** The item check's refusal, or what a save that passes warns of. */
  const checked = async (
    input: DocumentInput,
    key: string,
    contentTypeKey: string,
    parentKey: string | null | undefined,
  ): Promise<Refusal | { warnings?: string[] }> => {
    if (!options.checkItem) return {}
    const result = await options.checkItem({
      key,
      contentTypeKey,
      parentKey,
      name: input.variants[0]?.name ?? '',
      names: input.variants.map((variant) => variant.name),
      values: input.values,
    })
    if (result?.refused) return refuse('invalid', 400, result.refused)
    if (result?.errors && result.errors.length > 0) return validationRefusal(result.errors)
    return result?.warnings && result.warnings.length > 0 ? { warnings: result.warnings } : {}
  }
  /** Runs a write in its transaction, keeping the names it could not have for the answer (739). */
  const naming = () => {
    const named: NameTaken[] = []
    return {
      named,
      by:
        <T>(write: (tx: DocumentRepository, txDb: Db) => Promise<T>) =>
        async (tx: DocumentRepository, txDb: Db): Promise<T> => {
          const done = await write(tx, txDb)
          named.push(...tx.namesNotFree())
          return done
        },
      answer: (check: { warnings?: string[] } = {}): Pick<Done, 'warnings' | 'named'> =>
        named.length === 0
          ? check
          : { warnings: [...(check.warnings ?? []), ...named.map(nameTakenWords)], named },
    }
  }
  const isRefusal = (value: unknown): value is Refusal => (value as { ok?: unknown }).ok === false
  /** Story 903: a new item of a deleted type is refused; the system acts on what was decided. */
  const typeDeleted = async (actor: Actor, typeKey: string): Promise<Refusal | undefined> => {
    const why =
      actor.kind === 'system' ? undefined : await (await types()).deletedRefusal(typeKey, workspace)
    return why ? refuse('invalid', 400, why) : undefined
  }

  /** Story 558: a value for a property the type has not, as the request sees it, is refused. */
  const unknownRefusal = async (
    of: { key: string } | { typeKey: string },
    values: readonly DocumentValue[],
  ): Promise<Refusal | undefined> => {
    const unknown = await repo.unknownProperty(
      of,
      values.map((v) => v.alias),
    )
    return unknown ? refuse('invalid', 400, unknown.message) : undefined
  }

  return {
    /** Whether the actor may do this at a page, or make one under it. */
    permits,
    /** Story 887: `languagesRefused`, asked before anything else is done for an act. */
    languagesRefused,

    async create(actor: Actor, input: DocumentInput): Promise<Result<{ key: string }>> {
      if (!(await permits(actor, 'create', input.parentKey ?? 'root'))) return forbidden()
      const startless = await blueprintGone(input)
      if (startless) return startless
      if (!languagesAllowed(actor, culturesSaved(input))) return forbidden()
      const covered = await draftOrCovered(actor, made(input))
      if (covered) return covered
      const deleted = await typeDeleted(actor, input.contentTypeKey)
      if (deleted) return deleted
      const unknown = await unknownRefusal({ typeKey: input.contentTypeKey }, input.values)
      if (unknown) return unknown
      const denied = await propertyRefusal(
        actor,
        await propertiesOfType(input.contentTypeKey),
        [],
        input.values,
      )
      if (denied) return denied
      const twice = duplicateBlockAlias(input.values)
      if (twice) return refuse('invalid', 400, sharedAlias(twice))
      const misplaced = await placement(actor, input.contentTypeKey, input.parentKey)
      if (misplaced) return refuse('invalid', 400, misplaced)
      const blocked = await repo.validate(input, null, 'blocks')
      if (blocked.length > 0) return validationRefusal(blocked)
      const check = await checked(input, input.key, input.contentTypeKey, input.parentKey)
      if (isRefusal(check)) return check
      try {
        const userId = await userIdOf(actor)
        const names = naming()
        const created = await commit(
          actor,
          names.by((tx) => tx.create({ ...input, userId })),
          (doc) => [{ type: 'created', key: doc.key }],
        )
        changed()
        return { ok: true, key: created.key, ...names.answer(check) }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async save(
      actor: Actor,
      key: string,
      sent: DocumentInput,
      precondition: Precondition = {},
    ): Promise<Result<{ revision?: string }>> {
      const existing = await repo.byKey(key)
      if (!existing) return refuse('notFound', 404, NOT_FOUND)
      const { said, whole: input, write } = await savedInTheirs(repo, actor, key, sent, existing)
      if (!(await permits(actor, 'save', key))) return forbidden()
      if (!languagesAllowed(actor, culturesSaved(said))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const covered = await draftOrCovered(actor, { key, does: 'change' })
      if (covered) return covered
      const unknown = await unknownRefusal({ key }, input.values)
      if (unknown) return unknown
      const denied = await propertyRefusal(
        actor,
        await repo.propertyTypeKeys(key),
        existing.values,
        input.values,
      )
      if (denied) return denied
      const shared = await sharedRefusal(actor, existing, input.values)
      if (shared) return shared
      const twice = duplicateBlockAlias(input.values)
      if (twice) return refuse('invalid', 400, sharedAlias(twice))
      const unbased = revisionRefusal(actor, precondition)
      if (unbased) return unbased
      // Story 456: a draft may leave a field empty, but not hold blocks Umbraco refuses.
      const blocked = await repo.validate({ ...write, key }, null, 'blocks')
      if (blocked.length > 0) return validationRefusal(blocked)
      const check = await checked(input, key, existing.contentTypeKey, undefined)
      if (isRefusal(check)) return check
      try {
        const userId = await userIdOf(actor)
        const names = naming()
        const updated = await commit(
          actor,
          names.by((tx) =>
            tx.update({
              ...write,
              key,
              // The content type never changes on a save.
              contentTypeKey: existing.contentTypeKey,
              userId,
              expectedRevision: precondition.expectedRevision,
            }),
          ),
          (doc) => (doc ? [{ type: 'saved', key }] : []),
          [key],
        )
        if (!updated) return refuse('notFound', 404, NOT_FOUND)
        changed()
        return { ok: true, revision: updated.revision, ...names.answer(check) }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async createAndPublish(
      actor: Actor,
      input: DocumentInput,
      cultures: string[] | null,
    ): Promise<Result<{ key: string }>> {
      for (const kind of ['create', 'publish'] as const)
        if (!(await permits(actor, kind, input.parentKey ?? 'root'))) return forbidden()
      const inWhole = await wholeRefusal(null, 'publish')
      if (inWhole) return inWhole
      if (!languagesAllowed(actor, cultures) || !languagesAllowed(actor, culturesSaved(input)))
        return forbidden()
      const lacking = await languageLacking(cultures)
      if (lacking) return lacking
      const startless = await blueprintGone(input)
      if (startless) return startless
      const covered = await coveredRefusal(actor, made(input))
      if (covered) return covered
      const deleted = await typeDeleted(actor, input.contentTypeKey)
      if (deleted) return deleted
      const unknown = await unknownRefusal({ typeKey: input.contentTypeKey }, input.values)
      if (unknown) return unknown
      const denied = await propertyRefusal(
        actor,
        await propertiesOfType(input.contentTypeKey),
        [],
        input.values,
      )
      if (denied) return denied
      const twice = duplicateBlockAlias(input.values)
      if (twice) return refuse('invalid', 400, sharedAlias(twice))
      const misplaced = await placement(actor, input.contentTypeKey, input.parentKey)
      if (misplaced) return refuse('invalid', 400, misplaced)
      const check = await checked(input, input.key, input.contentTypeKey, input.parentKey)
      if (isRefusal(check)) return check
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.newPageRefusal(
          gate.who,
          input.parentKey,
          input.contentTypeKey,
        )
        if (refusal) return needsApproval(refusal)
      }
      // Story 726: checked only, it stands for a page made and then published, refused as that is.
      if (options.checkOnly === true) {
        const blocked = await repo.publishBlocked(input, cultures)
        if (blocked) return refusalFrom(blocked)
      }
      const errors = options.checkOnly === true ? [] : await repo.validate(input, cultures)
      if (errors.length > 0) return validationRefusal(errors)
      try {
        const userId = await userIdOf(actor)
        // One transaction: a page that cannot be published is not left behind as a draft.
        const names = naming()
        const result = await commit(
          actor,
          names.by((tx) => tx.createAndPublish({ ...input, userId }, cultures)),
          (done) =>
            done.ok ? [{ type: 'createdAndPublished', key: done.document.key, cultures }] : [],
        )
        if (!result.ok) return validationRefusal(result.errors)
        changed()
        return { ok: true, key: result.document.key, ...names.answer(check) }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async saveAndPublish(
      actor: Actor,
      key: string,
      sent: DocumentInput,
      cultures: string[] | null,
      precondition: Precondition = {},
    ): Promise<Result<{ revision?: string }>> {
      const existing = await repo.byKey(key)
      if (!existing) return refuse('notFound', 404, NOT_FOUND)
      const { said, whole: input, write } = await savedInTheirs(repo, actor, key, sent, existing)
      for (const kind of ['save', 'publish'] as const)
        if (!(await permits(actor, kind, key))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const inWhole = await wholeRefusal(key, 'publish')
      if (inWhole) return inWhole
      if (!languagesAllowed(actor, culturesSaved(said))) return forbidden()
      const barred = await languagesRefused(actor, [key], 'publish', cultures)
      if (barred) return barred
      const covered = await coveredRefusal(actor, { key, does: 'change' }, { key, does: 'publish' })
      if (covered) return covered
      const unknown = await unknownRefusal({ key }, input.values)
      if (unknown) return unknown
      const denied = await propertyRefusal(
        actor,
        await repo.propertyTypeKeys(key),
        existing.values,
        input.values,
      )
      if (denied) return denied
      const shared = await sharedRefusal(actor, existing, input.values)
      if (shared) return shared
      const twice = duplicateBlockAlias(input.values)
      if (twice) return refuse('invalid', 400, sharedAlias(twice))
      const unbased = revisionRefusal(actor, precondition)
      if (unbased) return unbased
      const check = await checked(input, key, existing.contentTypeKey, undefined)
      if (isRefusal(check)) return check
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.publishRefusal(gate.who, key, 'publish')
        if (refusal) return needsApproval(refusal)
      }
      if (options.checkOnly === true) {
        const blocked = await repo.publishBlocked(
          { contentTypeKey: existing.contentTypeKey, values: input.values },
          cultures,
        )
        if (blocked) return refusalFrom(blocked)
      } else if (options.checkOnly) {
        const errors = await repo.validate({ ...write, key }, cultures)
        if (errors.length > 0) return validationRefusal(errors)
      }
      try {
        const userId = await userIdOf(actor)
        const names = naming()
        const { done: result, settle } = await publishing(
          () => [{ key, saving: input }],
          cultures,
          (ask) =>
            commit(
              actor,
              names.by(async (tx, txDb) => {
                await ask(tx, txDb)
                return tx.updateAndPublish(
                  { ...write, key, userId, expectedRevision: precondition.expectedRevision },
                  cultures,
                )
              }),
              (done) => (done?.ok ? [{ type: 'savedAndPublished', key, cultures }] : []),
              [key],
            ),
        )
        if (!result) return refuse('notFound', 404, NOT_FOUND)
        if (!result.ok) return validationRefusal(result.errors)
        await settle()
        return { ok: true, revision: result.document.revision, ...names.answer(check) }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /**
     * Publishes a page now, or sets or clears its times: an entry that carries a schedule
     * publishes nothing, unless its publish time has passed (story 911).
     */
    async publish(
      actor: Actor,
      key: string,
      request: {
        cultures: string[] | null
        schedules?: readonly ScheduleEntry[]
        now?: number
        /** Checked when sent: a publish from a stale copy would publish what its sender never saw. */
        expectedRevision?: string
        /** The event an approval was given for; a later one is not published. */
        expectedHead?: number
        /** Run first in its transaction (story 962): what it throws undoes the publish, and is thrown. */
        first?: (tx: Db) => Promise<void>
      },
    ): Promise<Result<{ scheduledOnly: boolean; revision?: string }>> {
      if (!(await repo.byKey(key))) return refuse('notFound', 404, NOT_FOUND)
      if (!(await permits(actor, 'publish', key))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const schedules = request.schedules ?? []
      const timed = schedules.some((s) => s.publishTime !== null || s.unpublishTime !== null)
      // Story 793: in a workspace a time set on it is cleared, and it goes live with the workspace.
      const timesOnly =
        whole && schedules.length > 0 && (timed || (await repo.schedules(key)).length > 0)
      const inWhole = timesOnly
        ? await timeRefusal(key, schedules)
        : await wholeRefusal(key, 'publish')
      if (inWhole) return inWhole
      const barred = await languagesRefused(actor, [key], 'publish', request.cultures, schedules)
      if (barred) return barred
      const covered = await coveredRefusal(actor, { key, does: 'publish' })
      if (covered) return covered
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.publishRefusal(gate.who, key, 'publish')
        if (refusal) return needsApproval(refusal)
      }
      if (options.checkOnly) {
        const page = await repo.byKey(key)
        const blocked = page && (await repo.publishBlocked(page, request.cultures))
        if (blocked) return refusalFrom(blocked)
      }
      const now = request.now ?? Date.now()
      const later = (s: ScheduleEntry) => s.publishTime !== null && s.publishTime.getTime() > now
      try {
        const immediate = schedules.filter((s) => publishesNow(s, now))
        const scheduledOnly = timesOnly || (schedules.length > 0 && immediate.length === 0)
        const cultures = immediate.some((s) => s.culture !== null)
          ? immediate.flatMap((s) => (s.culture === null ? [] : [s.culture]))
          : request.cultures
        // Story 417: a time given, or one there to clear; a plain publish sends neither.
        const touchesSchedule =
          schedules.some((s) => s.publishTime !== null || s.unpublishTime !== null) ||
          (schedules.length > 0 && (await repo.schedules(key)).length > 0)
        // The schedule and the publish are one change: neither lands without the other.
        const { done: published, settle } = await publishing(
          () => [{ key }],
          cultures,
          (ask) =>
            commit(
              actor,
              async (tx, txDb) => {
                await request.first?.(txDb)
                if (!scheduledOnly) await ask(tx, txDb)
                if (schedules.length > 0)
                  await tx.setSchedule(
                    key,
                    schedules.map((s) => ({ ...s, publishTime: later(s) ? s.publishTime : null })),
                  )
                if (scheduledOnly) return 'scheduled' as const
                return tx.publish(key, cultures, {
                  expectedRevision: request.expectedRevision,
                  expectedHead: request.expectedHead,
                })
              },
              (done): DocumentEvent[] =>
                done === 'scheduled'
                  ? [{ type: 'scheduled', key, did: scheduleDid(schedules) }]
                  : done
                    ? [
                        {
                          type: 'published',
                          key,
                          cultures,
                          // Story 417: it set or cleared a time too, for its change to carry.
                          ...(touchesSchedule ? { scheduled: true } : {}),
                        },
                      ]
                    : [],
              [key],
            ),
        )
        if (published === 'scheduled') {
          changed()
          return { ok: true, scheduledOnly: true }
        }
        if (!published) return refuse('notFound', 404, NOT_FOUND)
        await settle()
        return { ok: true, scheduledOnly: false, revision: published.revision }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** Story 793: a page taken down is live again when the workspace is published. */
    async bringBack(actor: Actor, key: string, cultures: string[] | null): Promise<Result> {
      if (workspace === undefined)
        return refuse(
          'conflict',
          409,
          'A page is brought back in a workspace. In Main, publish it.',
        )
      if (!(await repo.byKey(key))) return refuse('notFound', 404, NOT_FOUND)
      if (!(await permits(actor, 'publish', key))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const barred = await languagesRefused(actor, [key], 'publish', cultures)
      if (barred) return barred
      try {
        const done = await commit(
          actor,
          (tx) => tx.bringBack(key, cultures),
          (page) => (page ? [{ type: 'broughtBack', key, cultures }] : []),
          [key],
        )
        if (!done) return refuse('notFound', 404, NOT_FOUND)
        changed()
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async unpublish(
      actor: Actor,
      key: string,
      cultures: string[] | null,
      /** Run first in its transaction, as a publish's is. */
      first?: (tx: Db) => Promise<void>,
    ): Promise<Result> {
      if (!(await repo.byKey(key))) return refuse('notFound', 404, NOT_FOUND)
      if (!(await permits(actor, 'unpublish', key))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const inWhole = await wholeRefusal(key, 'unpublish')
      if (inWhole) return inWhole
      const barred = await languagesRefused(actor, [key], 'unpublish', cultures)
      if (barred) return barred
      const covered = await coveredRefusal(actor, { key, does: 'unpublish' })
      if (covered) return covered
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.publishRefusal(gate.who, key, 'unpublish')
        if (refusal) return needsApproval(refusal)
      }
      try {
        const result = await commit(
          actor,
          async (tx, txDb) => {
            await first?.(txDb)
            return tx.unpublish(key, cultures)
          },
          (done) => (done ? [{ type: 'unpublished', key, cultures }] : []),
          [key],
        )
        if (!result) return refuse('notFound', 404, NOT_FOUND)
        changed()
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /**
     * Publishes or unpublishes several pages as one change: every page is checked
     * first, then all are written in one transaction, so a run never stops half
     * done. Parents first, so a child is not blocked by an ancestor the same run
     * takes live.
     */
    async publishMany(
      actor: Actor,
      keys: readonly string[],
      cultures: string[] | null,
      action: 'publish' | 'unpublish',
    ): Promise<
      | Result<{ changed: string[] }>
      | (Refusal & { blocked?: Array<{ key: string; reasons: string[] }> })
    > {
      const targets: NodeRow[] = []
      for (const key of keys) {
        const node = await nodes.byKey(key)
        if (!node || !repo.sees(node)) return refuse('notFound', 404, NOT_FOUND)
        targets.push(node)
      }
      targets.sort((a, b) => a.level - b.level)
      for (const node of targets) if (!(await permits(actor, action, node.key))) return forbidden()
      const binned = await binRefusal(actor, keys)
      if (binned) return binned
      for (const node of targets) {
        const inWhole = await wholeRefusal(node.key, action)
        if (inWhole) return inWhole
      }
      const barred = await languagesRefused(
        actor,
        targets.map((node) => node.key),
        action,
        cultures,
      )
      if (barred) return barred
      const covered = await coveredRefusal(
        actor,
        ...targets.map((node) => ({ key: node.key, does: action })),
      )
      if (covered) return covered
      const gate = gateFor(actor)
      if (!gate.skip)
        for (const node of targets) {
          const refusal = await options.approvals?.publishRefusal(gate.who, node.key, action)
          if (refusal) return needsApproval(refusal)
        }
      if (action === 'publish') {
        const selection = new Set(targets.map((node) => node.id))
        const blocked: Array<{ key: string; reasons: string[] }> = []
        for (const node of targets) {
          const reasons = await repo.publishBlockers(node.key, cultures, selection)
          if (reasons.length > 0) blocked.push({ key: node.key, reasons })
        }
        if (blocked.length > 0)
          return {
            ...refuse(
              'blocked',
              400,
              `${blocked.length} of ${targets.length} page(s) cannot be published, so nothing was published.`,
            ),
            blocked,
          }
      }
      try {
        const { done, settle } = await publishing(
          () => targets.map(({ key }) => ({ key })),
          cultures,
          (ask) =>
            commit(
              actor,
              async (tx, txDb) => {
                if (action === 'publish') await ask(tx, txDb)
                const out: string[] = []
                for (const node of targets) {
                  const result =
                    action === 'publish'
                      ? await tx.publish(node.key, cultures)
                      : await tx.unpublish(node.key, cultures)
                  if (result) out.push(node.key)
                }
                return out
              },
              (keys) =>
                keys.map(
                  (key): DocumentEvent =>
                    action === 'publish'
                      ? { type: 'published', key, cultures }
                      : { type: 'unpublished', key, cultures },
                ),
              targets.map((node) => node.key),
            ),
        )
        await settle()
        return { ok: true, changed: done }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** Sets when a page goes live or comes down, without publishing anything now. */
    async schedule(actor: Actor, key: string, entries: readonly ScheduleEntry[]): Promise<Result> {
      if (!(await repo.byKey(key))) return refuse('notFound', 404, NOT_FOUND)
      if (!(await permits(actor, 'publish', key))) return forbidden()
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const timed = await timeRefusal(key, entries)
      if (timed) return timed
      const barred =
        entries.length > 0
          ? await languagesRefused(actor, [key], 'publish', null, entries)
          : undefined
      if (barred) return barred
      const covered = await coveredRefusal(actor, { key, does: 'publish' })
      if (covered) return covered
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.publishRefusal(gate.who, key, 'publish')
        if (refusal) return needsApproval(refusal)
      }
      try {
        await commit(
          actor,
          (tx) => tx.setSchedule(key, entries),
          () => [{ type: 'scheduled', key, did: scheduleDid(entries) }],
          [key],
        )
        changed()
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async publishBranch(
      actor: Actor,
      key: string,
      cultures: string[] | null,
      includeUnpublished: boolean,
    ): Promise<Result<{ published: string[]; failed: Array<{ key: string; reason: string }> }>> {
      const root = await placeOf(key)
      if (!root) return refuse('notFound', 404, NOT_FOUND)
      if (actor.kind === 'user') {
        const below = await db.q
          .selectFrom('node')
          .select('unique_id')
          .where((eb) =>
            eb.or([eb('id', '=', root.node.id), eb('path', 'like', `${root.node.path},%`)]),
          )
          .orderBy('level')
          .execute()
        const keys = below.map((row) => normaliseUuid(String(row.unique_id)))
        for (const each of keys) if (!(await permits(actor, 'publish', each))) return forbidden()
        const barred = await languagesRefused(actor, keys, 'publish', cultures)
        if (barred) return barred
      }
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const inWhole = await wholeRefusal(key, 'publish')
      if (inWhole) return inWhole
      const lacking = await languageLacking(cultures)
      if (lacking) return lacking
      if (workspace === undefined && options.coveredBy) {
        const below = await db.q
          .selectFrom('node')
          .select('unique_id')
          .where((eb) =>
            eb.or([eb('id', '=', root.node.id), eb('path', 'like', `${root.node.path},%`)]),
          )
          .orderBy('level')
          .execute()
        const covered = await coveredRefusal(
          actor,
          ...below.map((row) => ({
            key: normaliseUuid(String(row.unique_id)),
            does: 'publish' as const,
          })),
        )
        if (covered) return covered
      }
      const gate = gateFor(actor)
      if (!gate.skip) {
        const refusal = await options.approvals?.branchRefusal(gate.who, key)
        if (refusal) return needsApproval(refusal)
      }
      try {
        const { done: result, settle } = await publishing(
          async (tx) => [key, ...(await tx.keysBelow(key))].map((each) => ({ key: each })),
          cultures,
          (ask) =>
            commit(
              actor,
              async (tx, txDb) => {
                await ask(tx, txDb)
                return tx.publishBranch(key, cultures, includeUnpublished)
              },
              (done) => (done ? [{ type: 'branchPublished', key, published: done.published }] : []),
              [key],
            ),
        )
        if (!result) return refuse('notFound', 404, NOT_FOUND)
        await settle()
        return { ok: true, ...result }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async trash(actor: Actor, key: string): Promise<Result> {
      const result = await trashMany(actor, [key])
      if (result.ok) return { ok: true }
      return result.kind === 'forbidden' ? forbidden() : result
    },

    trashMany,

    /** Deletes a page for good; `fromBin` refuses one that is not in the recycle bin. */
    async delete(actor: Actor, key: string, options_: { fromBin?: boolean } = {}): Promise<Result> {
      const node = await nodes.byKey(key)
      if (!node || !repo.sees(node)) return refuse('notFound', 404, NOT_FOUND)
      if (options_.fromBin && !node.trashed) return refuse('invalid', 400, NOT_IN_BIN)
      const guarded = await protectedRefusal([node], 'delete')
      if (guarded) return guarded
      if (!(await permits(actor, 'delete', options_.fromBin ? 'bin' : key))) return forbidden()
      // A workspace takes nothing out of a bin; in Main what was deleted goes, with all that went with it.
      const act = workspace === undefined ? 'remove' : 'change'
      const binned = await binRefusal(actor, [key], act)
      if (binned) return binned
      // The recycle bin is Main's alone: what is in it is deleted there.
      if (!node.trashed) {
        const covered = await coveredRefusal(actor, { key, does: 'delete' })
        if (covered) return covered
      }
      // Stories 411, 931: deleted from outside the bin, its change carries it and all below it.
      const removed = await heldByAccess(actor, () =>
        commit(
          actor,
          async (tx, txDb) => {
            if (options_.fromBin && !(await tx.nodes.byKey(key))?.trashed) throw new NotInBin()
            await assertOut(tx, txDb, actor, [key], act)
            const inMain = workspace === undefined
            const limits = inMain ? await keptLimits(txDb, [node]) : undefined
            const was = node.trashed
              ? undefined
              : await removedWith(tx, key, limits?.get(normaliseUuid(key)))
            const below = was && inMain ? await keptBelow(txDb, tx, node) : undefined
            const kept = { ...(was ? { was } : {}), ...(below ? { below } : {}) }
            return { done: await tx.delete(key), kept }
          },
          ({ done, kept }): DocumentEvent[] =>
            done ? [{ type: 'deleted', key, name: node.text ?? null, ...kept }] : [],
        ),
      )
      if (isRefusal(removed)) return removed
      if (!removed.done) return refuse('notFound', 404, NOT_FOUND)
      changed()
      return { ok: true }
    },

    async emptyBin(actor: Actor): Promise<Result<{ deleted: number }>> {
      if (workspace !== undefined)
        return refuse('conflict', 409, 'The recycle bin is Main’s: empty it there.')
      if (!(await permits(actor, 'emptyBin', 'bin'))) return forbidden()
      // One change: each page deleted is announced as a delete from the bin is,
      // and the emptying itself is recorded once.
      const deleted = await heldByAccess(actor, () =>
        commit(
          actor,
          async (tx) => {
            const roots = await tx.trashedRoots()
            const keys = await branchKeys(db, roots)
            return { gone: await deleteTogether(tx, roots), keys }
          },
          ({ gone, keys }): DocumentEvent[] => [
            ...gone.map((node): DocumentEvent => ({ type: 'deleted', ...node, fromBin: true })),
            { type: 'binEmptied', keys: gone.length > 0 ? keys : [] },
          ],
        ),
      )
      if (isRefusal(deleted)) return deleted
      changed()
      return { ok: true, deleted: deleted.gone.length }
    },

    /**
     * Deletes some of what is in the recycle bin for good, as one removal: all of them or none.
     * A dry run says whether it would be refused.
     */
    async deleteFromBin(
      actor: Actor,
      keys: readonly string[],
      many: {
        dryRun?: boolean
        /** Asked of each under the lock, before anything goes: what it throws leaves them all. */
        first?: (tx: Db, key: string) => Promise<void>
      } = {},
    ): Promise<Result<{ deleted: number }>> {
      if (workspace !== undefined)
        return refuse('conflict', 409, 'The recycle bin is Main’s: empty it there.')
      const found = await pagesFor(keys)
      if (!Array.isArray(found)) return found
      if (found.some((node) => !node.trashed)) return refuse('invalid', 400, NOT_IN_BIN)
      const guarded = await protectedRefusal(found, 'delete')
      if (guarded) return guarded
      if (!(await permits(actor, 'delete', 'bin'))) return forbidden()
      const binned = await binRefusal(actor, keys, 'remove')
      if (binned) return binned
      if (many.dryRun)
        return (await accessRefusalOf(actor, 'delete', keys)) ?? { ok: true, deleted: found.length }
      const deleted = await heldByAccess(actor, () =>
        commit(
          actor,
          async (tx, txDb) => {
            // Asked again under the lock: one restored since stays, and so do the rest.
            const now = await tx.nodes.byKeys(found.map((node) => node.key))
            if (now.length < found.length || now.some((node) => !node.trashed)) throw new NotInBin()
            await assertOut(tx, txDb, actor, keys, 'remove')
            for (const node of now) await many.first?.(txDb, node.key)
            return deleteTogether(tx, now)
          },
          (gone) => gone.map((node): DocumentEvent => ({ type: 'deleted', ...node })),
        ),
      )
      if (isRefusal(deleted)) return deleted
      changed()
      return { ok: true, deleted: deleted.length }
    },

    async restore(
      actor: Actor,
      key: string,
      targetKey: string | null | undefined,
      { orTop = false }: { orTop?: boolean } = {},
    ): Promise<Result<{ change?: MadeChange }>> {
      if (!(await permits(actor, 'restore', 'bin'))) return forbidden()
      const original = await repo.originalParent(key)
      // Back where it was needs no type rule, as a restore with no target does: an
      // extension's root is placed under a parent whatever that parent allows (story 459).
      const backWhereItWas =
        original !== undefined &&
        (targetKey === null
          ? original === null
          : !!original && !!targetKey && normaliseUuid(targetKey) === normaliseUuid(original))
      const asks = restoringAsks(targetKey === undefined || backWhereItWas)
      const into = targetKey === undefined ? original : targetKey
      if (!(await permits(actor, asks, into ?? 'root'))) return forbidden()
      const nested = await binRefusal(actor, [key], 'remove')
      if (nested) return nested
      const binned = await nodes.byKey(key)
      const waits = binned && (await repo.whyStaysInBin([binned]))
      if (waits) return refuse('conflict', 409, waits)
      if (targetKey !== undefined && !backWhereItWas) {
        const misplaced = await misplacedAt(actor, key, targetKey)
        if (misplaced) return refuse('invalid', 400, misplaced)
      }
      try {
        if (options.restoring) {
          const asked = { kind: 'document', key, target: targetKey, orTop } as const
          const done = await options.restoring(actor, asked)
          if (done.ok) changed()
          return done
        }
        const names = naming()
        const userId = await userIdOf(actor)
        const binnedFrom = await repo.binnedFrom(key)
        const result = await commit(
          actor,
          names.by(async (tx, txDb) => {
            await assertOut(tx, txDb, actor, [key], 'remove')
            return tx.restore(key, targetKey, { userId })
          }),
          (done) =>
            done === 'notFound' || done === 'invalid'
              ? []
              : [{ type: 'restored', key, binnedFrom }],
          [key],
          [],
        )
        if (result === 'notFound')
          return refuse('notFound', 404, 'The document is not in the recycle bin.')
        if (result === 'invalid')
          return refuse(
            'invalid',
            400,
            'The restore target does not exist or is in the recycle bin.',
          )
        changed()
        return { ok: true, ...names.answer() }
      } catch (error) {
        if (error instanceof AccessPageError) return accessRefusal(error, actor)
        return refusalFrom(error, options.refusalReason)
      }
    },

    async move(actor: Actor, key: string, targetKey: string | null): Promise<Result> {
      const result = await moveMany(actor, [key], targetKey)
      if (result.ok) {
        const { changed: _changed, unchanged: _unchanged, ...done } = result
        return done
      }
      return result.kind === 'forbidden' ? forbidden() : result
    },

    moveMany,

    async copy(
      actor: Actor,
      key: string,
      targetKey: string | null,
      copyOptions: { includeDescendants: boolean; dryRun?: boolean; key?: string },
    ): Promise<Result<{ key: string | null }>> {
      if (!(await permits(actor, 'copy', key))) return forbidden()
      if (!(await permits(actor, 'intoTarget', targetKey ?? 'root'))) return forbidden()
      if (!(await isDocument(key)))
        return refuse('notFound', 404, 'The document or target could not be found.')
      if (copyOptions.includeDescendants) {
        const inTheWay = await notTheirsToCopy(actor, key)
        if (inTheWay > 0)
          return refuse(
            'forbidden',
            403,
            `You may not copy ${inTheWay} ${inTheWay === 1 ? 'page' : 'pages'} below it, so nothing was copied. Copy the page alone, or the pages below it that you may.`,
          )
      }
      // Only the top page is placed anew: the pages below it keep the parents they had.
      const misplaced = await misplacedAt(actor, key, targetKey)
      if (misplaced) return refuse('invalid', 400, misplaced)
      const source = await nodes.byKey(key)
      const typeKey = await typeOf(key)
      if (source && typeKey) {
        const covered = await coveredRefusal(actor, {
          parentKey: targetKey,
          contentTypeKey: typeKey,
          name: source.text ?? key,
          does: 'make',
        })
        if (covered) return covered
      }
      if (copyOptions.dryRun) {
        const target = targetKey ? await nodes.byKey(targetKey) : undefined
        if (targetKey && (!target || !repo.sees(target)))
          return refuse('notFound', 404, 'The document or target could not be found.')
        if (target?.trashed) return refuse('invalid', 400, 'The parent is in the recycle bin.')
        return { ok: true, key: null }
      }
      try {
        const userId = await userIdOf(actor)
        const copied = await commit(
          actor,
          (tx) =>
            tx.copy(key, targetKey, {
              includeDescendants: copyOptions.includeDescendants,
              userId,
              ...(copyOptions.key === undefined ? {} : { key: copyOptions.key }),
            }),
          (copyKey) => (copyKey ? [{ type: 'copied', key, copyKey }] : []),
        )
        if (!copied) return refuse('notFound', 404, 'The document or target could not be found.')
        changed()
        return { ok: true, key: copied }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async sort(
      actor: Actor,
      parentKey: string | null,
      sorting: ReadonlyArray<{ key: string; sortOrder: number }>,
      sortOptions: { dryRun?: boolean } = {},
    ): Promise<Result> {
      if (!(await permits(actor, 'sort', parentKey ?? 'root'))) return forbidden()
      for (const item of sorting) if (!(await permits(actor, 'sort', item.key))) return forbidden()
      const ordered = [...(parentKey ? [parentKey] : []), ...sorting.map((item) => item.key)]
      const binned = await binRefusal(actor, ordered)
      if (binned) return binned
      const covered = await coveredRefusal(
        actor,
        ...sorting.map((item) => ({ key: item.key, does: 'move' as const })),
      )
      if (covered) return covered
      if (sortOptions.dryRun) {
        const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.Root
        const children = await nodes.byKeys(sorting.map((item) => item.key))
        const fits =
          parentId !== undefined &&
          children.length === sorting.length &&
          children.every((node) => repo.sees(node) && node.parentId === parentId)
        return fits
          ? { ok: true }
          : refuse('notFound', 404, 'The parent, or one of the items, could not be found under it.')
      }
      try {
        const before = await options.redirects?.captureChildren(parentKey)
        const order = await childOrder(parentKey)
        const result = await commit(
          actor,
          async (tx, txDb) => {
            await options.redirects?.keep(txDb, before)
            return tx.sort(parentKey, sorting)
          },
          (done) => (done === 'notFound' ? [] : [{ type: 'sorted', parentKey, before: order }]),
          [],
          ordered,
        )
        if (result === 'notFound')
          return refuse(
            'notFound',
            404,
            'The parent, or one of the items, could not be found under it.',
          )
        changed()
        await options.redirects?.commit(before)
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async sortChildrenBy(
      actor: Actor,
      parentKey: string | null,
      field: 'Name' | 'CreateDate' | 'UpdateDate',
      direction: 'Ascending' | 'Descending',
      culture: string | null = null,
    ): Promise<Result> {
      if (!(await permits(actor, 'sort', parentKey ?? 'root'))) return forbidden()
      const binned = await binRefusal(actor, parentKey ? [parentKey] : [])
      if (binned) return binned
      const lacking = await repo.cultureLacking([culture])
      if (lacking) return refuse('invalid', 400, lacking.message)
      const covered = await coveredRefusal(
        actor,
        ...(await childOrder(parentKey)).map((key) => ({ key, does: 'move' as const })),
      )
      if (covered) return covered
      try {
        const before = await options.redirects?.captureChildren(parentKey)
        const order = await childOrder(parentKey)
        const result = await commit(
          actor,
          async (tx, txDb) => {
            await options.redirects?.keep(txDb, before)
            return tx.sortChildrenBy(parentKey, field, direction, culture)
          },
          (done) => (done === 'notFound' ? [] : [{ type: 'sorted', parentKey, before: order }]),
          [],
          parentKey ? [parentKey] : [],
        )
        if (result === 'notFound') return refuse('notFound', 404, NOT_FOUND)
        changed()
        await options.redirects?.commit(before)
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** What `rollback` would do, for whoever may do it (story 599). */
    async rollbackPlan(
      actor: Actor,
      versionId: string,
      scope: RollbackScope = {},
    ): Promise<Result<{ plan: RollbackPlan }>> {
      const version = await repo.atVersion(versionId)
      const plan = version && (await repo.rollbackPlan(versionId, scope))
      if (!plan) return refuse('notFound', 404, 'The version could not be found.')
      if (!(await permits(actor, 'rollback', plan.key))) return forbidden()
      const binned = await binRefusal(actor, [plan.key])
      if (binned) return binned
      const barred = plan.cultures.filter((c) => !languagesAllowed(actor, [c]))
      if (barred.length > 0) return refuse('forbidden', 403, rollbackRefusal(barred, scope))
      if (sharedRestore(actor, plan, version.document))
        return refuse('forbidden', 403, SHARED_REFUSAL)
      const theirs = await restoreRefusal(actor, plan.key, versionId, scope)
      if (theirs) return theirs
      return { ok: true, plan }
    },

    /**
     * A version made the draft again: all of it, some languages, or chosen properties
     * (story 592), each language it writes one the actor may edit.
     */
    async rollback(
      actor: Actor,
      versionId: string,
      precondition: Precondition = {},
      scope: RollbackScope = {},
    ): Promise<Result<{ revision?: string }>> {
      const document = await repo.atVersion(versionId)
      if (!document) return refuse('notFound', 404, 'The version could not be found.')
      if (!(await permits(actor, 'rollback', document.document.key))) return forbidden()
      const binned = await binRefusal(actor, [document.document.key])
      if (binned) return binned
      const plan = await repo.rollbackPlan(versionId, scope)
      const barred = (plan?.cultures ?? []).filter((c) => !languagesAllowed(actor, [c]))
      if (barred.length > 0) return refuse('forbidden', 403, rollbackRefusal(barred, scope))
      if (sharedRestore(actor, plan, document.document))
        return refuse('forbidden', 403, SHARED_REFUSAL)
      const theirs = await restoreRefusal(actor, document.document.key, versionId, scope)
      if (theirs) return theirs
      const covered = await coveredRefusal(actor, { key: document.document.key, does: 'change' })
      if (covered) return covered
      try {
        const userId = await userIdOf(actor)
        const names = naming()
        const result = await commit(
          actor,
          names.by((tx) => tx.rollback(versionId, { ...precondition, scope, userId })),
          (done) => (done ? [{ type: 'rolledBack', key: done.key, versionId }] : []),
          [document.document.key],
        )
        if (!result) return refuse('notFound', 404, 'The version could not be found.')
        changed()
        return { ok: true, revision: result.revision, ...names.answer() }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async setDomains(
      actor: Actor,
      key: string,
      assignment: DomainAssignment,
    ): Promise<
      | Exclude<SetDomainsResult, { status: 'ok' }>
      | { status: 'notFound' }
      | { status: 'forbidden' }
      | { status: 'inBin'; reason: string }
      | { status: 'ok'; file?: string }
    > {
      const node = await nodes.byKey(key)
      if (!node || node.objectType !== repo.objectType) return { status: 'notFound' }
      // A page's hostnames are the site's, as its users are: never a workspace's.
      if (workspace !== undefined) return { status: 'forbidden' }
      if (!(await permits(actor, 'domains', key))) return { status: 'forbidden' }
      const reason = await inBinWords(actor, [key])
      if (reason) return { status: 'inBin', reason }
      const result = await commit(
        actor,
        async (tx, txDb) => {
          const binned = await inBinWords(actor, [key], 'change', tx, txDb)
          if (binned) return { status: 'inBin' as const, reason: binned }
          const set = await new DomainRepository(txDb).setForNode(node.id, assignment)
          // Every node routes by hostname from its published cache, so they are all told.
          if (set.status === 'ok') await repoInstruction(node.key, txDb)
          return set
        },
        (set) => (set.status === 'ok' ? [{ type: 'domainsAssigned', key: node.key }] : []),
      )
      if (result.status !== 'ok') return result
      changed()
      const file = await options.afterDomains?.(node, assignment)
      return file ? { status: 'ok', file } : { status: 'ok' }
    },

    /**
     * Who may see a page. Story 460: in a workspace, its copy of the page holds the rule
     * until its merge; in Main, the event says the rule before and after for its change.
     */
    async setPublicAccess(
      actor: Actor,
      key: string,
      input: PublicAccessInput,
      change: 'added' | 'set',
    ): Promise<PublicAccessStatus> {
      if (!(await isDocument(key))) return 'content-not-found'
      if (!(await permits(actor, 'publicAccess', key))) return 'forbidden'
      if (await inBinWords(actor, [key])) return 'in-bin'
      if (await coveredRefusal(actor, { key, does: 'change' })) return 'covered'
      if (!(await isDocument(input.loginDocumentKey))) return 'login-node-not-found'
      if (!(await isDocument(input.errorDocumentKey))) return 'error-node-not-found'
      /** Story 816: one in the recycle bin, asked again as the rule is written. */
      const binned = async (on: Db): Promise<PublicAccessStatus | undefined> => {
        const held = new NodeRepository(on, { workspace })
        if ((await held.byKey(input.loginDocumentKey))?.trashed) return 'login-node-not-found'
        if ((await held.byKey(input.errorDocumentKey))?.trashed) return 'error-node-not-found'
        return undefined
      }
      const early = await binned(db)
      if (early) return early
      let late: PublicAccessStatus | undefined
      const after = pageAccess({
        loginNode: input.loginDocumentKey,
        errorNode: input.errorDocumentKey,
        memberGroups: input.memberGroupNames,
        memberUserNames: input.memberUserNames,
      })
      const before = await ruleNow(key)
      const saved = await commit(
        actor,
        async (tx, txDb) => {
          late = (await inBinWords(actor, [key], 'change', tx, txDb))
            ? 'in-bin'
            : await binned(txDb)
          if (late) return false
          if (workspace !== undefined) return tx.setWorkspaceAccess(key, after)
          const done = await new PublicAccessRepository(txDb).save({
            nodeKey: key,
            loginNodeKey: input.loginDocumentKey,
            errorNodeKey: input.errorDocumentKey,
            memberGroupNames: input.memberGroupNames,
            memberUserNames: input.memberUserNames,
          })
          if (done) await accessInstruction(txDb)
          return done !== undefined
        },
        (done) => (done ? [{ type: 'publicAccessChanged', key, change, before, after }] : []),
        [key],
        [],
      )
      if (!saved) return late ?? 'content-not-found'
      changed()
      return 'ok'
    },

    async removePublicAccess(actor: Actor, key: string): Promise<PublicAccessStatus> {
      if (!(await isDocument(key))) return 'content-not-found'
      if (!(await permits(actor, 'publicAccess', key))) return 'forbidden'
      if (await inBinWords(actor, [key])) return 'in-bin'
      if (await coveredRefusal(actor, { key, does: 'change' })) return 'covered'
      let late = false
      const before = await ruleNow(key)
      if (workspace !== undefined && before === null) return 'entry-not-found'
      const removed = await commit(
        actor,
        async (tx, txDb) => {
          late = (await inBinWords(actor, [key], 'change', tx, txDb)) !== undefined
          if (late) return false
          if (workspace !== undefined) return tx.setWorkspaceAccess(key, null)
          const done = await new PublicAccessRepository(txDb).remove(key)
          if (done) await accessInstruction(txDb)
          return done
        },
        (done) =>
          done
            ? [{ type: 'publicAccessChanged', key, change: 'removed', before, after: null }]
            : [],
        [key],
        [],
      )
      if (!removed) return late ? 'in-bin' : 'entry-not-found'
      changed()
      return 'ok'
    },

    /** Story 1150: why a page in the recycle bin is left as it is, for a transport to say. */
    inBinWords: (actor: Actor, key: string) => inBinWords(actor, [key]),

    /** Story 669: the refusal a covered write to Main meets, for a transport to answer first. */
    coveredRefusal,

    /** Story 460: who may see a page itself, as these operations read it: `null` for none. */
    async publicAccessOf(key: string): Promise<PageAccess | null> {
      return ruleNow(key)
    },

    /** The repository these operations write through, for reads that go with them. */
    repository: repo,
  }

  /** Without its blueprint, nothing says who may see the page (story 1010). */
  async function blueprintGone({ copyOf }: DocumentInput): Promise<Refusal | undefined> {
    if (copyOf === undefined) return undefined
    const node = await nodes.byKey(copyOf)
    if (node && isOfType(node, ObjectTypes.DocumentBlueprint, workspace)) return undefined
    return refuse(
      'invalid',
      400,
      'The blueprint this page starts from is no longer there. Start the page again.',
    )
  }

  async function isDocument(key: string): Promise<boolean> {
    const node = await nodes.byKey(key)
    // Story 460: in a workspace, a page made there is one too.
    return node !== undefined && repo.sees(node)
  }

  /** Story 460: the rule on a page itself: the workspace's where it set one, else Main's. */
  async function ruleNow(key: string): Promise<PageAccess | null> {
    const own = workspace === undefined ? undefined : await repo.workspaceAccess(key)
    if (own !== undefined) return own
    return new PublicAccessRepository(db).ruleOf(key)
  }

  /**
   * A page that leaves out what a visitor may not open changes with who may,
   * so a change to it moves the checkpoint, and every page's ETag (story 258).
   */
  async function accessInstruction(on: Db): Promise<void> {
    await appendCacheInstruction(on, {
      kind: 'content',
      payload: { publicAccess: true },
      by: options.repository?.nodeId,
    })
  }

  /** The content cache instruction other nodes rebuild on. */
  async function repoInstruction(key: string, on: Db = db): Promise<void> {
    if (workspace !== undefined) return
    await appendCacheInstruction(on, {
      kind: 'content',
      payload: { key },
      by: options.repository?.nodeId,
    })
  }
}

/**
 * A workspace's operations (story 375): the same rules over the workspace's
 * pages, audited naming the workspace, and announced nowhere else. No
 * webhook, notification, live event, redirect or approval: a workspace's work
 * reaches anyone else only by its merge (story 380).
 */
export function createWorkspaceOperations(
  options: Pick<
    DocumentOperationsOptions,
    | 'db'
    | 'repository'
    | 'refusalReason'
    | 'checkItem'
    | 'protectedPage'
    | 'approvedHere'
    | 'checkOnly'
    | 'publishesHere'
  >,
  workspace: { id: number; name: string },
): DocumentOperations {
  return createDocumentOperations({
    db: options.db,
    repository: { ...options.repository, workspace: workspace.id },
    events: workspaceAuditSink(workspace.name),
    refusalReason: options.refusalReason,
    checkItem: options.checkItem,
    protectedPage: options.protectedPage,
    ...(options.approvedHere ? { approvedHere: options.approvedHere } : {}),
    ...(options.checkOnly ? { checkOnly: options.checkOnly } : {}),
    ...(options.publishesHere ? { publishesHere: true } : {}),
  })
}

/** Each write's audit entry, saying which workspace it was made in. */
export function workspaceAuditSink(name: string, kind?: ContentKind): EventSink {
  return {
    async record(tx, event, actor) {
      const entry = auditEntryFor(event, actor, kind)
      const audit = new AuditLog(tx)
      const subject =
        event.type === 'deleted'
          ? { entityType: entry.entityType, entityKey: event.key, entityName: event.name }
          : entry.entityKey
            ? await audit.describe(entry.entityType, entry.entityKey)
            : undefined
      const where = `In the workspace "${name}"`
      await audit.record({
        ...entry,
        entityType: subject?.entityType ?? entry.entityType,
        entityKey: subject?.entityKey ?? entry.entityKey,
        entityName: subject?.entityName ?? null,
        detail: entry.detail ? `${where}. ${entry.detail}` : where,
      })
    },
  }
}
