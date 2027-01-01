/**
 * Workspaces in the server (story 375). A Management API request names its
 * workspace with the `Crombolo-Workspace` header; the router asks `scope` once
 * the request is authorised, and the handler runs with the workspace held for
 * it. Only the document port and operations read what is held, and pass it on
 * to the repository explicitly: nothing below them reads it. Opening, listing,
 * sharing and discarding are crombolo's own routes, at `<plugin>/api/workspaces`,
 * as is merging one into Main (story 380).
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type ChangeAct,
  type ChangeKind,
  hasCultureAccess,
  hasSection,
  mayChangeArea,
  mayChangeAt,
  mayDocumentAt,
  type Principal,
  WORKSPACE_OPERATIONS,
  WORKSPACE_REFUSALS,
} from '@crombolo/api-management/domain'
import {
  type DocumentOperations,
  deniedBlockLanguage,
  deniedPropertyWrite,
  deniedPropertyWrites,
  deniedSharedWrite,
  draftsNamed,
  type ElementOperations,
  environmentsApart,
  fieldsNamed,
  fieldWords,
  inReleaseWords,
  lackedBelow,
  type MergePlan,
  mergeBlockers,
  type PageMergePlan,
  putUpBy,
  REMOVED_PAGE_PREFIX,
  type ScheduledConflict,
  type WorkspaceMergeOutcome,
  writesEveryProperty,
} from '@crombolo/content'
import {
  ADMIN_GROUP_ALIAS,
  DocumentPermissions as D,
  type DocumentAggregate,
  type EventMessage,
  isPublicFileKey,
  maySharedFields,
  normaliseUuid,
  ObjectTypes,
  problemDetails,
  problemResponse,
  RemotePermissions,
  reached,
  saidOnce,
  sameValue,
} from '@crombolo/core'
import {
  ACCESS_PREFIX,
  AnswerOutdatedError,
  afterWrite,
  appliedWith,
  assertNodeMayWrite,
  asTimed,
  BASELINE_NODE_STATE,
  type ChangeItem,
  ChangeRepository,
  ChangeSourceRepository,
  ContentTypeRepository,
  cannotUndo,
  changeKeyOf,
  changeStateOf,
  changesOfWorkspaces,
  clearScratchOf,
  type Db,
  DocumentRepository,
  describeRefFailure,
  draftLanguages,
  evenPublished,
  goingAhead,
  inChunks,
  isPlainKey,
  isWorkspaceMember,
  keepFromBin,
  keptText,
  type LinkEnd,
  LinkedWorkspaceRepository,
  lastWorkedIn,
  MAIN_WORKSPACE_KEY,
  mainWriter,
  NEWER_DRAFT_BESIDE,
  type NodePlace,
  type NodeRefResolution,
  NodeRepository,
  type NodeSchemaState,
  nodePlaces,
  ORDER_PREFIX,
  type PagePlace,
  PLACE_PREFIX,
  PUBLISHED_ALREADY,
  placesIn,
  type RuleKept,
  readWorkflows,
  type StagedDraft,
  type StoredWorkflow,
  scratchRecordsOf,
  shownAs,
  type TransferChange,
  TransferRunRepository,
  textIfKept,
  UnknownLanguageError,
  UnknownPropertyError,
  UserGroupRepository,
  UserRepository,
  type Workspace,
  type WorkspaceChange,
  type WorkspaceChangeSaid,
  WorkspaceFileRepository,
  type WorkspaceGoLive,
  WorkspaceGoLiveRepository,
  WorkspaceRefusedError,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  type WorkspaceUntil,
  workBegins,
} from '@crombolo/data'
import { isActionPath } from './action-modules.ts'
import { recordAudit } from './adapters/audit.ts'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import { ApprovalRefused, type Approvals } from './approvals.ts'
import type { ReadyToMerge } from './approved-ready.ts'
import { fixesCodeIn, heldBackTold } from './broken-before.ts'
import { vouchedWorkspaceOf } from './bundle-api.ts'
import { areaOfFile } from './change-areas.ts'
import { doneIn } from './change-does.ts'
import { emptyFolderSaid, foldersLeftEmpty } from './change-folders.ts'
import { holdsAnything, inOneStep, type OneStep } from './change-only.ts'
import { packedWhole } from './change-public-files.ts'
import type { ChangeTransfer, StageOutcome } from './change-transfer.ts'
import { imagesAmong } from './changes-api.ts'
import { resolveNamed, resolveWithin } from './content-commands/reach.ts'
import { DefinitionsRefused, isWorkflowKey } from './definition-tree.ts'
import { typeKept } from './file-merge-refused.ts'
import { stagedByImport } from './import-source.ts'
import { languageRefusals } from './language-refusals.ts'
import { LIBRARY_FOLDER } from './library-folder-change.ts'
import {
  isLinkedState,
  type LinkedWorkspaces,
  LinkRefused,
  linkAsked,
} from './linked-workspaces.ts'
import { lockedWrite } from './locked-writes.ts'
import { GROUPS_DEFINED_OUTSIDE } from './managed-users.ts'
import { groupLackingAt, groupsNotLookedUp, openPageSaid } from './members-remote.ts'
import type { PublishMade, WorkspaceMerging } from './node-operations.ts'
import {
  HIDDEN_ITEM,
  namesJoined,
  namesTold,
  openable,
  openableNodes,
  problemsTold,
  typeKeptTold,
  waitingTold,
} from './openable.ts'
import type { PageComments } from './page-comments.ts'
import type { PersonalDetailsGuard } from './personal-details.ts'
import {
  ASKED_SAID,
  type AskedView,
  type AskerTold,
  createPublishRequests,
  noteAsked,
  type PublishRequests,
} from './publish-requests.ts'
import { createPublishing } from './publishing.ts'
import { createReleaseRoutes } from './release-routes.ts'
import { createReleases, mayManageReleases, type ReleasesService } from './releases.ts'
import { restoreRefusal } from './restore-one.ts'
import { any, type Gate, type Params, read, routeTable, write, writes } from './route-table.ts'
import { tellingIn } from './said-beside.ts'
import { ACCEPT_SCHEDULED } from './scheduled-in-main.ts'
import { kindCounts, kindsOf, listedRecord } from './scratch-listed.ts'
import { originOf } from './seo.ts'
import type { SharedCheckResult } from './shared-check.ts'
import { standsOf, timeOf } from './waiting-changes.ts'
import type { TellOptions, Told } from './without-approval.ts'
import { acceptedWith, agreedNow, lossesOf, shownLoss } from './workspace-acceptance.ts'
import { approverIn, inAWorkflow } from './workspace-approvers.ts'
import {
  type PageResult,
  pageVerdict,
  type WorkspaceChecks,
  type WorkspaceRendered,
} from './workspace-checks.ts'
import {
  type Copied,
  type CopiedFile,
  type CopiedPage,
  type CopyPlan,
  CopyRefused,
  createWorkspaceCopy,
  isPage as isCopiedPage,
} from './workspace-copy.ts'
import {
  ConflictsWithScheduled,
  createWorkspaceGoLive,
  GO_LIVE_REASONS,
  GO_LIVE_SAID,
  type GoLiveTold,
  type WorkspaceGoLiveService,
} from './workspace-go-live.ts'
import {
  pageWrittenTo,
  SAVED_FROM_MAIN_HEADER,
  SAVED_ITEM_HEADER,
  WORKSPACE_HEADER,
  workspaceHeaderOf,
} from './workspace-header.ts'
import { losingAsked, losingPagesFor } from './workspace-loss-pages.ts'
import { fileName, markedIn, workspaceMarks } from './workspace-marks.ts'
import { nowLivePages } from './workspace-now-live.ts'
import {
  type PublicFileAnswer,
  putCodeFile,
  putPublicFile,
  removeCodeFile,
  removePublicFile,
} from './workspace-public-files.ts'
import {
  type ApprovedActs,
  approvedActs,
  asRequestRefused,
  createWorkspaceRequests,
  RequestRefused,
  type WorkspaceRequests,
  workflowApproves,
  workspaceCoverage,
} from './workspace-requests.ts'
import { type FileMergePlan, FileMergeRefused, type WorkspaceSchema } from './workspace-schema.ts'
import { createWorkspaceUntil, UNTIL_SAID, type WorkspaceUntilService } from './workspace-until.ts'
import {
  answersOf,
  fileCards,
  pageCards,
  pageClashes,
  shownCards,
  type UpdateAnswer,
  type UpdateCard,
} from './workspace-update.ts'
import { writingAsked, writtenByOthers } from './written-by-others.ts'

export { WORKSPACE_HEADER, workspaceHeaderOf }

/** What putting a file in a workspace, or taking one out, answers. */
const putSaid = (done: PublicFileAnswer & { ok: true }, method: 'PUT' | 'DELETE') => ({
  path: done.path,
  ...(done.size === undefined ? {} : { size: done.size }),
  ...(method === 'PUT' ? { replaced: done.change === 'replaced' } : {}),
  ...(done.change === 'as-it-is' ? { unchanged: true } : {}),
})

const oneOrTheOther = (key: string) =>
  isPublicFileKey(key)
    ? 'A public file is kept as it is here or as Main has it, never written as text.'
    : 'This file isn’t text: it is kept as it is here or as Main has it.'

const held = new AsyncLocalStorage<Workspace>()

/** The workspace the request being answered works in; undefined for Main. */
export const currentWorkspace = (): Workspace | undefined => held.getStore()

/** Story 684: `work` run in a workspace, as a request naming it is: the command line's `--workspace`. */
export const runInWorkspace = <T>(workspace: Workspace, work: () => Promise<T>): Promise<T> =>
  held.run(workspace, work)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Whether someone may work in a workspace: its owner, one of its members, or someone in one
 * of the groups it is shared with (story 451).
 */
export const mayUse = (workspace: Workspace, principal: Principal): boolean =>
  isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? [])

const problem = (status: number, title: string, detail?: string) =>
  problemResponse(problemDetails({ title, status, ...(detail ? { detail } : {}) }))

/** What an administrator may read of a workspace they are not in, when they ask to (story 401). */
/**
 * What may be read of a workspace by someone not in it (stories 401, 416): an
 * administrator who asks, and an editor it is shown to, alike. Each a GET, but `check`
 * and `open`, which change nothing.
 */
const WORKSPACE_READS = new Set([
  'changes',
  'publish',
  'conflicts',
  'diff',
  'errors',
  'pages',
  'files',
  'render',
  'members',
  // Story 667: what its trees and pages mark, and its request, for an approver looking round.
  'marks',
  'request',
  // Story 793: that it has said which pages now go live changes nothing in it.
  'now-live',
  // Story 734: the person's own temporary records, whoever else it is shared with.
  'records',
  // Story 730: which workspace on which other site it is linked to.
  'link',
])
const POSTED_READS = new Set(['check', 'open'])

/** Story 650: what applying, sending back or opening a staged change needs. */
const APPLY_REFUSED = 'This needs "Apply changes from another copy of the site".'

/** The settings a scope reads, each request. */
export interface WorkspaceScopeOptions {
  /** Story 388: the site takes its content only by a change. */
  locked?: () => boolean
  /** Where a locked site's content is edited, to name in its refusals (story 412). */
  editedAt?: () => string | null
  /** Story 552: the API clients that define the site's user groups, locked or not. */
  groupsManagedBy?: () => readonly string[]
  /** The workspace's copy of the schema files, taken as it opens (story 376). */
  schema?: () => WorkspaceSchema | undefined
  /** Story 667: whether this person decides its waiting request, so may look round it. */
  approves?: (workspace: Workspace, principal: Principal) => Promise<boolean>
}

/**
 * The router's scope for a request: undefined without the header, or for an
 * operation the workspace does not change; a refusal where the workspace is not the caller's, or it cannot hold what the operation does.
 */
/**
 * Story 529: a workspace still holding files from before 0.94, which merging would write
 * back into the site. It is neither opened nor merged until converted; discarding it is.
 */
export const LEFT_BEHIND = {
  title: 'This workspace was made before 0.94',
  detail:
    'It holds definitions this release no longer reads. Run `crombolo upgrade definitions` on the site to bring it up to date, or discard it.',
} as const

export function createWorkspaceScope(db: Db, options: WorkspaceScopeOptions = {}) {
  const workspaces = new WorkspaceRepository(db)
  const files = new WorkspaceFileRepository(db)
  /** The workspace a request names, where this person may make the request in it. */
  const admitted = async (
    request: Request,
    principal: Principal | undefined,
  ): Promise<Workspace | undefined> => {
    const key = workspaceHeaderOf(request)
    const found = key && principal && UUID.test(key) ? await workspaces.asked(key) : undefined
    if (!found || !principal) return undefined
    if (mayUse(found, principal)) return found
    if (request.method !== 'GET') return undefined
    // Story 459: an extension answering a visitor on this workspace's site reads it there.
    // Story 667: whoever decides its waiting request reads it, to look round it; story 675:
    // and its approvers once it is sent back, to take part in its comments.
    return vouchedWorkspaceOf(request) === found.key ||
      (await options.approves?.(found, principal)) === true
      ? found
      : undefined
  }
  /** Story 890: the workspace an operation is answered in, for whether it may be. */
  const answeredIn = async (
    request: Request,
    principal: Principal,
    operation: { operationId: string },
  ): Promise<Workspace | undefined> =>
    WORKSPACE_OPERATIONS.has(operation.operationId) ? admitted(request, principal) : undefined
  const scope = async (
    request: Request,
    principal: Principal | undefined,
    operation: { operationId: string },
  ) => {
    const key = workspaceHeaderOf(request)
    const pages = WORKSPACE_OPERATIONS.has(operation.operationId)
    // Story 543: on a locked site every content write is refused, not only a workspace's.
    if (options.locked?.() && writes(request.method)) {
      const lock = lockedWrite(operation.operationId, principal, options.groupsManagedBy?.() ?? [])
      if (lock === 'content') return lockedRefusal(options.editedAt?.())
      if (lock === 'managed-outside')
        return problemResponse(
          problemDetails({
            title: 'Managed outside this site',
            detail: GROUPS_DEFINED_OUTSIDE,
            status: 403,
            operationStatus: 'DefinedOutside',
          }),
        )
    }
    if (!key) return undefined
    const refusal = WORKSPACE_REFUSALS.get(operation.operationId)
    if (!pages && !refusal) return undefined
    const found = await admitted(request, principal)
    // Someone else's workspace answers as one that is not there, so none is revealed.
    if (!found) return problem(404, 'There is no such workspace.')
    if (found.state === 'merged')
      return problem(409, 'This workspace was published', 'Open another to go on working.')
    if ((await files.leftBehind(found.id)).length > 0)
      return problem(409, LEFT_BEHIND.title, LEFT_BEHIND.detail)
    if (refusal) return problem(409, 'Not in a workspace', refusal)
    // Story 664: one waiting for approval changes only once it is decided, sent back or withdrawn.
    if (found.sent && request.method !== 'GET') {
      const said = sentProblem(found)
      return problem(409, said.title, said.detail)
    }
    // Story 716: a page saved into it from Main, where it already changes that page; story
    // 720: or the item of a kind the save names, by the name its tree knows it by.
    if (request.headers.get(SAVED_FROM_MAIN_HEADER) === 'true' && writes(request.method)) {
      const item = request.headers.get(SAVED_ITEM_HEADER)?.trim()
      if (item) {
        if (markedIn((await workspaceMarks(db, found.id)).items, item))
          return problem(409, alreadyChanges(found.name, 'item'))
      } else {
        const page = pageWrittenTo(request)
        if (page && (await workspaces.changes(found.id)).some((c) => sameKey(c.key, page)))
          return problem(409, alreadyChanges(found.name))
      }
    }
    // Story 383: a staged change is looked at and applied, never edited where it is staged.
    if (found.stagedReadOnly && request.method !== 'GET')
      return problem(
        409,
        found.stagedChanges ? 'This workspace holds a staged change' : 'This is not a workspace',
        editedWhere(found),
      )
    const workspace = found
    const notifications: EventMessage[] = []
    return {
      notifications,
      run: async <T>(fn: () => Promise<T>): Promise<T> => {
        // Story 558: the types it has not changed are read as Main has them now.
        await options.schema?.()?.follow({ id: workspace.id, key: workspace.key })
        return held.run(workspace, () => tellingIn(notifications, fn))
      },
    }
  }
  return Object.assign(scope, { answeredIn })
}

/** Story 720: the kinds whose bar `save-choices` answers, beside a page's. */
const KINDS_SAVED: ReadonlySet<string> = new Set(['media', 'library', 'types', 'settings'])

/** Story 434: why a workspace cannot be discarded while its content types are used outside it. */
export function usedElsewhereWords(
  workspace: { name: string },
  uses: ReadonlyArray<{ name: string; type: string; workspace: string | null }>,
  /** How many more use them that the person asking may not open. */
  hidden = 0,
): string {
  const shown = uses
    .slice(0, 5)
    .map(
      (use) =>
        `"${use.name}" (${use.type}) ${use.workspace === null ? 'in Main' : `in the workspace "${use.workspace}"`}`,
    )
  const more = uses.length > 5 ? `${uses.length - 5} more` : ''
  const by =
    hidden > 0
      ? namesJoined(more ? [...shown, more] : shown, hidden)
      : `${shown.join(', ')}${more && `, and ${more}`}`
  return `"${workspace.name}" cannot be discarded: content types it made are used by ${by}. Change or remove those first.`
}

const userIdOf = async (db: Db, principal: Principal): Promise<{ userId?: number }> => {
  const user = await db.q
    .selectFrom('user_account')
    .select('id')
    .where('key', '=', normaliseUuid(principal.id))
    .execute()
  return user[0] ? { userId: Number(user[0].id) } : {}
}

/**
 * An object whose every call goes to the workspace's own when the request
 * holds one: the document port and operations, so a handler written for Main
 * works in a workspace unchanged.
 */
export function inWorkspaces<T extends object>(shared: T, make: (workspace: Workspace) => T): T {
  return new Proxy(shared, {
    get(target, prop, receiver) {
      const workspace = currentWorkspace()
      const actual = workspace ? make(workspace) : target
      const value = Reflect.get(actual, prop, workspace ? actual : receiver)
      return typeof value === 'function' ? value.bind(actual) : value
    },
  })
}

/** A workspace as its routes answer it. */
export interface WorkspaceView {
  key: string
  name: string
  visibility: 'members' | 'editors'
  /** What it is for, in its owner's words. */
  description: string | null
  /** The colour its owner chose, `#rrggbb`; null for the one it is given. */
  colour: string | null
  /** Whether the person asking is in it, and may change it. */
  member: boolean
  ownerKey: string
  memberKeys: string[]
  /** The user groups it is shared with (story 451). */
  groupKeys: string[]
  mine: boolean
  /** Story 407: whether it is in conflict with Main, and over how many items, as last found. */
  conflicted: boolean
  conflicts: number
  /** Story 416: a change from another site, staged to be looked at and applied. */
  staged: boolean
  /** Story 730: its copy on another site, by the site and its name there; absent for none. */
  linked?: { site: string; name: string }
  /** Story 664: sent for approval and not merged, so read only until it is decided. */
  sent: boolean
  /** Story 1138: asked to be published by someone who may not, and not answered. */
  requested: boolean
  /** The request, for whoever may open it; and whether the person asking may make one. */
  asks?: AskedView | undefined
  mayAsk?: boolean
  /** Story 1148: only a change: in no list of workspaces, and read only until it is made one. */
  changeOnly: boolean
  /** Story 787: since when it is approved and waiting to be merged; null otherwise. */
  approvedAt: string | null
  /** Story 788: the time it goes live at, while it waits or once it was not published then. */
  goLive?: ScheduledView
  /** Story 788: published at the time it was scheduled for: which, and who set it. */
  wentLive?: { at: string; by: { key: string; name: string } }
  /** Story 787: in the list, for one sent, approved or scheduled: its owner's name and its number of changes. */
  owner?: string
  changes?: number
  /** Story 667: listed because the person asking decides its waiting request, to look round it. */
  reviewing?: boolean
  /**
   * Story 650: whether the person asking may merge it; each change still asks its own.
   * Story 664: never one a workflow covers, which is sent for approval instead.
   */
  mayPublish: boolean
  /** Story 664: a workflow covers what it would merge, so it is sent for approval. */
  covered: boolean
  /** Story 1117: when the pages it puts up come down again. */
  until?: string
  /** Story 1117: the pages it was to take down that are gone, or down already. */
  passedOver?: string[]
  /** Story 790: the release it is in, and whether the person asking may put it in one. */
  release?: { key: string; name: string }
  mayRelease: boolean
  state: 'open' | 'published'
  /** Story 1147: its change: what `changes/<id>` takes, the key it has, and how it stands. */
  change?: WorkspaceChangeSaid
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

/** Story 788: a scheduled workspace's time, and what stands in its way. */
export interface ScheduledView {
  at: string
  by: { key: string; name: string }
  /** `cannot-publish` while something is in its way; `not-published` once its time passed. */
  state: 'scheduled' | 'cannot-publish' | 'not-published'
  reason: string | null
  /** Story 789: its conflicts with one scheduled before it wait to be settled. */
  settle?: true
  /** Whether the person asking may take the time off. */
  mayUnschedule: boolean
}

/** What a request asks of who sees a workspace (story 384). */
function privacyOf(asked: Record<string, unknown>): { visibility?: 'members' | 'editors' } {
  return asked.visibility === 'members' || asked.visibility === 'editors'
    ? { visibility: asked.visibility }
    : {}
}

/** The colour a request asks for: `#rrggbb`, null to clear, undefined for none asked, false when not one. */
function colourOf(asked: Record<string, unknown>): string | null | undefined | false {
  if (!('colour' in asked)) return undefined
  if (asked.colour === null) return null
  return typeof asked.colour === 'string' && /^#[0-9a-f]{6}$/i.test(asked.colour)
    ? asked.colour.toLowerCase()
    : false
}

/** What a request says a workspace is for: undefined when it says nothing, null to clear it. */
function descriptionOf(asked: Record<string, unknown>): string | null | undefined {
  if (asked.description === null) return null
  if (typeof asked.description !== 'string') return undefined
  return asked.description.trim().slice(0, 1000) || null
}

/** A workspace's state as it is answered: `merged` is only how it is stored. */
const stateOf = (workspace: Pick<Workspace, 'state'>): 'open' | 'published' =>
  workspace.state === 'merged' ? 'published' : 'open'

const viewOf = (
  workspace: Workspace,
  principal: Principal,
  conflicts: number,
  mayApply: (principal: Principal) => boolean,
  covered = false,
  /** Whether there is a release it could go in, one the person may make included. */
  releasable = true,
): WorkspaceView => ({
  key: workspace.key,
  visibility: workspace.visibility,
  description: workspace.description,
  colour: workspace.colour ?? null,
  member: mayUse(workspace, principal),
  name: workspace.name,
  ...(workspace.until ? { until: workspace.until.at.toISOString() } : {}),
  ownerKey: workspace.ownerKey,
  memberKeys: workspace.memberKeys,
  groupKeys: workspace.groupKeys,
  mine: workspace.ownerKey === normaliseUuid(principal.id),
  conflicted: conflicts > 0,
  conflicts,
  staged:
    !!workspace.stagedChanges &&
    (workspace.goLive ? workspace.stagedAsCame : workspace.stagedReadOnly === true),
  sent: workspace.sent === true,
  changeOnly: workspace.changeOnly,
  requested: workspace.asks !== undefined,
  approvedAt: workspace.approvedAt?.toISOString() ?? null,
  mayPublish:
    !covered &&
    !workspace.release &&
    !workspace.asks &&
    (mayMerge(workspace, principal, mayApply) || mayMergeApproved(workspace, principal, mayApply)),
  covered,
  mayRelease:
    (releasable || workspace.release !== undefined) &&
    !workspace.asks &&
    mayMergeOpen(workspace, principal, mayApply),
  ...(workspace.release
    ? { release: { key: workspace.release.key, name: workspace.release.name } }
    : {}),
  state: stateOf(workspace),
  publishedAt: workspace.mergedAt?.toISOString() ?? null,
  createdAt: workspace.createdAt.toISOString(),
  updatedAt: workspace.updatedAt.toISOString(),
})

type Client = {
  ipAddress: string | null
  forwardedFor: string | null
  /** Story 785: the command line's own, through the publishing request; story 788: the timer's. */
  source?: 'cli' | 'job'
}

/** Story 447: Main as the workspace routes answer it, first in their list. */
export const MAIN_VIEW = {
  key: MAIN_WORKSPACE_KEY,
  name: 'Main',
  main: true,
  visibility: 'editors',
  description: 'What the site holds and serves.',
  colour: null,
  member: false,
  ownerKey: null,
  memberKeys: [],
  groupKeys: [],
  mine: false,
  conflicted: false,
  conflicts: 0,
  staged: false,
  sent: false,
  requested: false,
  approvedAt: null,
  mayPublish: false,
  covered: false,
  state: 'open',
  publishedAt: null,
  createdAt: null,
  updatedAt: null,
} as const

/** Why Main does not answer a workspace's route (story 447), by the route. */
export const SHARED_REFUSALS: Record<string, string> = {
  rename: 'Main cannot be renamed: it is what the site holds.',
  discard: 'Main cannot be discarded or deleted: it is what the site holds.',
  members: 'Main has no members: everyone who may use workspaces may read it.',
  publish: 'Main is not published: it is what workspaces are published to.',
  update: 'Main is not brought up to date: it is what workspaces are brought up to.',
  conflicts: 'Main has no conflicts of its own: a conflict is a workspace’s, with Main.',
  pending: 'Main has nothing waiting to go: what it holds is the site.',
  'site-files':
    'Main’s own code is not carried here: change it in a workspace, and it arrives when that is published.',
  'public-files':
    'Main’s public files are not changed here: change them in a workspace, and they arrive when that is published.',
  files: 'Main’s files are not a workspace’s changes: `crombolo changes` lists what changed them.',
  change: 'Main is not taken as a change: stage a workspace, or apply a change made elsewhere.',
  marks: 'Main marks nothing: a mark is what a workspace changed of it.',
}

/** A link to Main as its routes answer it. */
export interface SharedLinkView {
  id: number
  madeBy: string
  writes: boolean
  createdAt: Date
  expiresAt: Date
  withdrawnAt: Date | null
}

/** What the workspace routes ask of Main (story 447). */
export interface SharedRoutes {
  /**
   * One of Main's pages, as the site serves it; `hidden` where `mayRead` refuses the page the
   * path resolves to (story 662).
   */
  render(path: string, mayRead?: (key: string) => Promise<boolean>): Promise<WorkspaceRendered>
  /** Main's own check (story 406). */
  check(since: string | undefined, all: boolean): Promise<SharedCheckResult | undefined>
  /** A single-use way in at the site's own address, for the person asking. */
  open(principal: Principal, path: string, request: Request): Promise<string | undefined>
  links: {
    make(
      principal: Principal,
      days: number,
      writes: boolean,
      request: Request,
    ): Promise<{ id: number; url: string; expiresAt: string; writes: boolean }>
    list(madeBy?: string): Promise<SharedLinkView[]>
    byId(id: number): Promise<SharedLinkView | undefined>
    withdraw(id: number): Promise<boolean>
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status })
const refused = (message: string, status: number) => json({ message }, status)

/** A route from before story 794: 410, naming the one now, for an older crombolo too. */
const goneFor = (route: string) =>
  refused(
    `This is now ${route}. A crombolo from before 0.111 needs upgrading to publish a workspace here.`,
    410,
  )

/** What publishing did, as it is answered: `published` for its pages. */
const publishedAs = ({
  merged,
  inTurn: _inTurn,
  ...outcome
}: Extract<WorkspaceMergeOutcome, { ok: true }>) => ({
  ...outcome,
  published: merged,
})

const endedAs = (how: LinkEnd) => (how === 'merged' ? 'published' : how)

/** Story 642: the site's own workspace is Main, so no other may be called so. */
export const MAIN_NAME_TAKEN = "Main is the site's own workspace: choose another name."
/** Story 729: a name another open workspace has. */
const nameTaken = (name: string) =>
  `Another open workspace is called "${name}": choose another name.`
export const isMainName = (name: string) => name.trim().toLowerCase() === 'main'

/** Story 678: a change goes between workspaces by a copy, and into Main only from a workspace. */
const COPY_MAIN = 'A change is copied between workspaces, never to or from Main.'

const COPY_CLOSED_THERE =
  'An item you may not open has to come too, and it can’t be put there, so this can’t be copied.'

const COPY_CLOSED =
  'An item you may not open has to come too, and you may not change it, so this can’t be copied.'

/** Story 678: the changes of a page a copy carries; a new order alone, or a page Main lost, is not. */
const ROWS_HIDDEN = 'Some of these rows are hidden from you, so choose one side.'
const COPIED_KINDS = new Set(['changed', 'made', 'move', 'trash', 'delete'])

/** Story 716: why a page saved from Main into this workspace is refused. */
export const alreadyChanges = (workspace: string, what: 'page' | 'item' = 'page') =>
  `${workspace} already changes this ${what}.`

const sameKey = (a: string, b: string) =>
  UUID.test(a) && UUID.test(b) && normaliseUuid(a) === normaliseUuid(b)

/** Story 383: why a staged change is not edited where it is staged. */
export const STAGED_READ_ONLY =
  'A staged change is not edited here: change it where it was made and stage it again.'

/** Story 1148: why what was done in one step is not edited. */
export const CHANGE_READ_ONLY =
  'This change can’t be edited as it is. Use "Edit in workspace" to go on with it.'

/** Why one that is read only as it was made takes no edit. Pure. */
export const editedWhere = (workspace: Pick<Workspace, 'stagedChanges'>): string =>
  workspace.stagedChanges ? STAGED_READ_ONLY : CHANGE_READ_ONLY

/** Story 1148: why only a change has no name, colour, members or comments of its own to change. */
export const NOT_A_WORKSPACE =
  'This is a change with no workspace. Make it a workspace to share it, comment on it or give it a colour.'

/** Story 664: why a workspace waiting for approval takes no change. */
export const SENT_READ_ONLY = "Waiting for approval, so it can't be changed."

/** Story 664: the same, as a problem's title and detail. */
export const SENT = { title: 'Waiting for approval', detail: SENT_READ_ONLY } as const

/** Story 787: why one approved and waiting to be merged takes no change. */
export const APPROVED_READ_ONLY = "Approved, so it can't be changed."

type SentWorkspace = Pick<Workspace, 'approvedAt' | 'goLive' | 'asks'>

/** Story 788: scheduled, and nothing else: no workflow covered it. */
const onlyScheduled = (workspace: SentWorkspace): boolean =>
  workspace.goLive !== undefined && workspace.approvedAt === undefined

/** Why a workspace sent for approval takes no change, as it stands. Pure. */
export const sentReadOnly = (workspace: SentWorkspace): string =>
  workspace.goLive
    ? GO_LIVE_SAID.readOnly
    : workspace.approvedAt
      ? APPROVED_READ_ONLY
      : workspace.asks
        ? ASKED_SAID.readOnly
        : SENT_READ_ONLY

/** The same, as a problem's title and detail. Pure. */
export const sentProblem = (workspace: SentWorkspace) =>
  workspace.goLive
    ? { title: 'Scheduled', detail: GO_LIVE_SAID.readOnly }
    : workspace.approvedAt
      ? { title: 'Approved', detail: APPROVED_READ_ONLY }
      : workspace.asks
        ? { title: 'Requested', detail: ASKED_SAID.readOnly }
        : SENT

/** "Prices is waiting for approval", or approved: for what another workspace asks of it. Pure. */
export const sentWords = (workspace: SentWorkspace & { name: string }, quoted = true): string =>
  `${quoted ? `"${workspace.name}"` : workspace.name} is ${sentState(workspace)}`

const sentState = (workspace: SentWorkspace): string =>
  workspace.goLive
    ? 'scheduled'
    : workspace.approvedAt
      ? 'approved and not published yet'
      : workspace.asks
        ? 'requested'
        : 'waiting for approval'

/** Story 968: why an open workspace is in use however long nobody has worked in it. Pure. */
export const inUseWords = (
  workspace: Pick<Workspace, 'approvedAt' | 'asks' | 'goLive' | 'release' | 'sent'>,
): string | undefined =>
  workspace.release
    ? `It is in the release “${workspace.release.name}”.`
    : workspace.sent
      ? `It is ${sentState(workspace)}.`
      : undefined

/** Story 1148: what has to be done before a change is made a workspace; undefined where nothing has. Pure. */
export const notEditable = (
  workspace: Pick<Workspace, 'approvedAt' | 'asks' | 'goLive' | 'release' | 'sent'>,
): string | undefined =>
  workspace.release
    ? `It is in the release “${workspace.release.name}”: take it out first.`
    : workspace.goLive
      ? 'It is scheduled: take its time off first.'
      : workspace.sent
        ? `It is ${sentState(workspace)}: withdraw its request first.`
        : undefined

/**
 * Story 1333: why the conflicts of one that is sent can't be answered, and what to do first where
 * this person `may` take its time off, or withdraw it. Pure.
 */
export const resolvedAfter = (workspace: SentWorkspace, may: boolean): string =>
  workspace.goLive
    ? `Scheduled.${may ? ' Unschedule it to resolve this.' : ''}`
    : workspace.approvedAt || workspace.asks
      ? sentReadOnly(workspace)
      : `Waiting for approval.${may ? ' Withdraw it to resolve this.' : ''}`

/** Story 664: what is still done to a workspace waiting for approval: looking, sharing, its request. */
const OPEN_WHILE_SENT = new Set([
  // Story 793: that its people have seen what goes live with it now.
  'now-live',
  // Story 730: what another site took of it, or that it is linked no longer, changes nothing in it.
  'link',
  // Story 734: a tester's temporary records are not what is approved.
  'records',
  'check',
  'open',
  'links',
  'members',
  'groups',
  'send',
  'withdraw',
  // Story 1138: asked for twice, or sent back by someone asked.
  'request-publish',
  'decline',
  // Story 1148: refused there, with what to do first.
  'editable',
  'without-approval',
  'request',
  // Story 793: that it has said which pages now go live changes nothing in it.
  'now-live',
  // Story 788: a scheduled one's time taken off.
  'unschedule',
  // Story 787: one approved and waiting is merged by hand, or opened to change.
  'reopen',
  'render',
])

/** Story 664: whether a route on a workspace waiting for approval would change it. Pure. */
export const sentRefuses = (
  method: string,
  sub: string | undefined,
  member: string | undefined,
  approved = false,
): boolean =>
  method !== 'GET' &&
  method !== 'HEAD' &&
  // Its name, description, colour and who sees it are not what is approved.
  !(sub === undefined && method === 'PATCH') &&
  // A copy takes nothing from it; a move is refused where it is made.
  !(sub === 'changes' && member === 'copy') &&
  !(approved && sub === 'publish' && !member) &&
  !OPEN_WHILE_SENT.has(sub ?? '')

/** Story 664: why a workspace a workflow covers is not merged directly. */
export const COVERED = 'A workflow covers this workspace: send it for approval.'

/** Story 457: what a staged workspace offers instead of being settled where it is staged. */
export const STAGED_WHOLE =
  'A staged change is applied whole or rejected whole: reject it, send it back to where it was made, or open it to work in to resolve it here.'

/** Why one that is read only as it was made is not settled a part at a time. Pure. */
export const takenWhole = (workspace: Pick<Workspace, 'stagedChanges'>): string =>
  workspace.stagedChanges ? STAGED_WHOLE : CHANGE_READ_ONLY

/** The same as the command line is told it, which has no such button. Pure. */
export const takenWholeByCommand = (
  workspace: Pick<Workspace, 'stagedChanges' | 'name'>,
): string =>
  workspace.stagedChanges
    ? STAGED_WHOLE
    : `This change can’t be edited as it is. Run \`crombolo changes edit "${workspace.name}"\` to make it a workspace.`

/** What a locked site says of a write it refuses (story 388), in the API and the back office. */
/**
 * Story 410: whether a path names a place on a workspace's own site and nothing else:
 * exactly one leading `/`, no backslash and no control character, so no parser can read
 * a scheme or a host into it. Pure.
 */
export const isSitePath = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.startsWith('/') &&
  !path.startsWith('//') &&
  !path.includes('\\') &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
  !/[\u0000-\u001f\u007f]/.test(path)

/**
 * A path on a site, as an address on that origin, or undefined when the path is not one
 * or the address made from it is anywhere else. Pure.
 */
export function onOrigin(path: string, origin: URL | string): URL | undefined {
  if (!isSitePath(path)) return undefined
  const base = new URL(origin)
  const url = new URL(path, base)
  return url.origin === base.origin ? url : undefined
}

/** A page's address as a path on a workspace's site: its path alone, or `/`. Pure. */
export function pageSitePath(url: string | null | undefined): string {
  if (!url) return '/'
  let path = url
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) {
    try {
      const at = new URL(url, 'http://localhost')
      path = `${at.pathname}${at.search}`
    } catch {
      return '/'
    }
  }
  return isSitePath(path) ? path : '/'
}

/**
 * Where a workspace's site is (story 415): on the address the request came to, forwarded
 * host and scheme followed, or with none, the site's application address; never the SEO
 * public address, which may be an app that serves no workspace. Its own host where
 * workspaces have them. Pure.
 */
export function workspaceOriginOf(
  key: string,
  request: Request | undefined,
  config: { applicationUrl: string },
  hosts?: { hostFor(key: string, host: string): string },
): URL {
  const origin = new URL(
    request ? originOf(request, config) : config.applicationUrl.replace(/\/$/, ''),
  )
  if (hosts) origin.host = hosts.hostFor(key, origin.host)
  return origin
}

export const CONTENT_LOCKED = {
  title: 'This site takes its content by change',
  detail:
    'Its pages, media, types and code are changed where they are made, and arrive here when that change is applied.',
}

/** What a locked site's refusal is told apart by. */
export const LOCKED_CODE = 'content-locked'

/** What a locked site's refusal says where it knows where content is edited (story 412). Pure. */
export const editedAtDetail = (editedAt: string) =>
  `This site's content is edited at ${editedAt}. Changes reach it from there.`

/** The same in one line, for what is not answered as a problem. Pure. */
export const lockedSays = (editedAt: string | null | undefined): string => {
  const at = editedAt?.trim()
  return `${CONTENT_LOCKED.title}. ${at ? editedAtDetail(at) : CONTENT_LOCKED.detail}`
}

/**
 * A locked site's refusal of a write (story 412): naming where content is edited, and
 * carrying it as `editedAt`, when the site knows it; today's words when it does not.
 */
export function lockedRefusal(editedAt: string | null | undefined, status = 409): Response {
  const at = editedAt?.trim() || undefined
  return problemResponse({
    ...problemDetails({
      title: CONTENT_LOCKED.title,
      status,
      detail: at ? editedAtDetail(at) : CONTENT_LOCKED.detail,
    }),
    code: LOCKED_CODE,
    ...(at ? { editedAt: at } : {}),
  } as ReturnType<typeof problemDetails>)
}

/** A workspace opened by staging a change, still only looked at and never merged. Pure. */
export const onlyStaged = (
  workspace: Pick<Workspace, 'state' | 'stagedChanges' | 'stagedReadOnly'>,
) =>
  workspace.state === 'open' &&
  !!workspace.stagedChanges?.length &&
  workspace.stagedReadOnly === true

/** One open workspace as an administrator sees it among them all (story 383). */
export interface PendingWorkspace {
  key: string
  name: string
  ownerKey: string
  ownerName: string | null
  createdAt: string
  /** When anyone last worked in it, whatever they did. */
  lastActivity: string
  ageDays: number
  /** The changes from another site it holds, if it was staged with them. */
  staged: Array<{ key: string; name: string | null }> | null
}

/** Every workspace still open, the least recently touched first. */
async function pendingWorkspaces(db: Db): Promise<PendingWorkspace[]> {
  const open = (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open')
  if (open.length === 0) return []
  const worked = await lastWorkedIn(db, open)
  const owners = await new UserRepository(db).byKeys([...new Set(open.map((w) => w.ownerKey))])
  const now = Date.now()
  return open
    .map((w) => {
      const at = worked.get(w.id) ?? w.updatedAt
      return {
        key: w.key,
        name: w.name,
        ownerKey: w.ownerKey,
        ownerName: owners.find((u) => normaliseUuid(u.key) === w.ownerKey)?.name ?? null,
        createdAt: w.createdAt.toISOString(),
        lastActivity: at.toISOString(),
        ageDays: Math.floor((now - w.createdAt.getTime()) / 86_400_000),
        staged:
          w.stagedChanges?.map(({ drafts, ...change }) => ({
            ...change,
            ...(drafts ? { drafts: drafts.map(draftNamed) } : {}),
          })) ?? null,
      }
    })
    .sort((a, b) => a.lastActivity.localeCompare(b.lastActivity))
}

const draftNamed = ({ key, variants }: StagedDraft) => ({ key, name: variants[0]?.name ?? key })

/** The media files a workspace's own values name (story 390). */
async function filesNamedBy(db: Db, workspaceId: number): Promise<string[]> {
  const rows = await db.q
    .selectFrom('property_value')
    .select(['varchar_value', 'text_value'])
    .where('workspace_id', '=', workspaceId)
    .execute()
  const found = new Set<string>()
  for (const row of rows)
    for (const text of [row.varchar_value, row.text_value])
      for (const match of String(text ?? '').matchAll(/\/media\/[^"'\s?#]+/g)) found.add(match[0])
  return [...found]
}

/** Whether someone holds "Apply changes from another copy of the site", as a remote asks. */
export const holdsApplyChanges = (principal: Principal): boolean =>
  principal.isAdmin || principal.permissions.includes(RemotePermissions.ApplyChanges)

/**
 * Whether someone may merge a workspace (story 650): whoever may work in it, or an
 * administrator; a staged change needs Apply changes as well. Each change it holds still
 * needs its own permission, which `mergeRefusals` and `fileRefusals` ask.
 */
export const mayMerge = (
  workspace: Workspace,
  principal: Principal,
  mayApply: (principal: Principal) => boolean,
): boolean =>
  (!workspace.sent || onlyScheduled(workspace) || workspace.asks !== undefined) &&
  mayMergeOpen(workspace, principal, mayApply)

/** Story 787: whether someone may merge one approved and waiting, by the same rule. */
export const mayMergeApproved = (
  workspace: Workspace,
  principal: Principal,
  mayApply: (principal: Principal) => boolean,
): boolean => workspace.approvedAt !== undefined && mayMergeOpen(workspace, principal, mayApply)

const mayMergeOpen = (
  workspace: Workspace,
  principal: Principal,
  mayApply: (principal: Principal) => boolean,
): boolean =>
  workspace.state === 'open' &&
  (principal.isAdmin ||
    mayUse(workspace, principal) ||
    workspace.askedOf === normaliseUuid(principal.id)) &&
  (!workspace.stagedChanges || mayApply(principal))

/** Each item's kind and where it stands in each of `places`, a workspace or Main, by its key. */
async function standsIn(
  db: Db,
  keys: readonly string[],
  places: Iterable<number | undefined>,
): Promise<Map<string, Array<NodePlace & { kind: ChangeKind }>>> {
  const out = new Map<string, Array<NodePlace & { kind: ChangeKind }>>()
  for (const some of inChunks(new Set(keys)))
    for (const workspace of new Set(places)) {
      const rows = await new NodeRepository(db, { workspace }).byKeys(some)
      const found = await nodePlaces(db, rows, workspace)
      for (const row of rows) {
        const kind = row.objectType ? KIND_OF[row.objectType] : undefined
        if (!kind) continue
        const key = normaliseUuid(row.key)
        const place = found.get(row.id) ?? { chain: [], trashed: false }
        out.set(key, [...(out.get(key) ?? []), { ...place, kind }])
      }
    }
  return out
}

/** Whether someone may open an item where it stands. */
export const mayOpenAt = (
  principal: Principal,
  { kind, chain, trashed }: NodePlace & { kind: ChangeKind },
) =>
  kind === 'document'
    ? mayDocumentAt(principal, chain, [D.Read])
    : mayChangeAt(principal, kind, chain, ['read'], trashed)

/**
 * Story 902: what a workspace holds that someone may not open, by name, there and in Main: a
 * workspace taken to another site carries both, so only one with none of it goes.
 */
export async function closedIn(
  db: Db,
  principal: Principal,
  workspace: Pick<Workspace, 'id'>,
  /** Whether they may read all of a file; story 855's hidden rows are the ones they may not. */
  mayReadFile?: (principal: Principal, path: string) => boolean,
): Promise<string[]> {
  if (principal.isAdmin) return []
  const workspaces = new WorkspaceRepository(db)
  const held = (await workspaces.changes(workspace.id)).filter(({ key }) => UUID.test(key))
  const stands = await standsIn(
    db,
    held.map(({ key }) => normaliseUuid(key)),
    [undefined, workspace.id],
  )
  const closed = held.filter(({ key }) =>
    stands.get(normaliseUuid(key))?.some((at) => !mayOpenAt(principal, at)),
  )
  const files = mayReadFile
    ? (await new WorkspaceFileRepository(db).changes(workspace.id)).filter(
        ({ path }) => !mayReadFile(principal, path),
      )
    : []
  return [
    ...new Set([
      ...closed.map(({ key, name }) => name || key),
      ...files.map((f) => fileName(keptText(f), f.path)),
    ]),
  ]
}

/** What a change not published yet does to an item, as a recorded one says it. */
const ACTION_OF: Partial<Record<WorkspaceChange['kind'], 'create' | 'recycle'>> = {
  made: 'create',
  trash: 'recycle',
  delete: 'recycle',
}

/**
 * Story 1147: what a workspace changes, each item once with its kind: all of it with `whole`, or
 * what someone may open, there and in Main.
 */
export async function itemsChanged(
  db: Db,
  principal: Principal,
  workspace: Pick<Workspace, 'id'>,
  changes: readonly WorkspaceChange[],
  whole: boolean,
): Promise<
  Array<{ key: string; name: string; kind: ChangeKind; action: 'create' | 'update' | 'recycle' }>
> {
  const items = new Map<string, { name: string; action: 'create' | 'update' | 'recycle' }>()
  for (const change of changes) {
    if (!UUID.test(change.key)) continue
    const key = normaliseUuid(change.key)
    const action = ACTION_OF[change.kind] ?? items.get(key)?.action ?? 'update'
    items.set(key, { name: change.name, action })
  }
  const stands = await standsIn(db, [...items.keys()], [undefined, workspace.id])
  return [...items].flatMap(([key, item]) => {
    const at = stands.get(key) ?? []
    const kind = at[0]?.kind
    return kind && (whole || at.every((one) => mayOpenAt(principal, one)))
      ? [{ key, kind, ...item }]
      : []
  })
}

/** Those of these items that someone may open where they stand in Main. */
export async function mayOpenAmong(
  db: Db,
  principal: Principal,
  keys: readonly string[],
): Promise<Set<string>> {
  if (principal.isAdmin || keys.length === 0) return new Set(keys)
  const stands = await standsIn(db, keys, [undefined])
  return new Set(keys.filter((key) => stands.get(key)?.every((at) => mayOpenAt(principal, at))))
}

/** Whether somebody may open each of these items, where its workspace has it; nobody asked, none. */
export async function mayOpenWithin(
  db: Db,
  principal: Principal | null,
  held: readonly { keys: readonly string[]; workspace: number }[],
): Promise<(key: string, workspace: number) => boolean> {
  const may = new Set<string>()
  if (principal)
    for (const [workspace, some] of Map.groupBy(held, (one) => one.workspace)) {
      const keys = some.flatMap((one) => one.keys.map(normaliseUuid))
      for (const [key, places] of await standsIn(db, keys, [workspace]))
        if (places.every((place) => mayOpenAt(principal, place))) may.add(`${workspace}|${key}`)
    }
  return (key, workspace) => may.has(`${workspace}|${normaliseUuid(key)}`)
}

/** Story 908: those of these items that someone may not open where they stand in Main, by name. */
export async function closedAmong(
  db: Db,
  principal: Principal,
  keys: Iterable<string>,
  /** Those judged by where they stood instead, once they are in the bin. */
  placed?: ReadonlyMap<string, unknown>,
): Promise<string[]> {
  return [...new Set((await closedNames(db, principal, keys, placed)).values())]
}

/** The same, each name by its item's key. */
async function closedNames(
  db: Db,
  principal: Principal,
  keys: Iterable<string>,
  placed: ReadonlyMap<string, unknown> = new Map(),
): Promise<Map<string, string>> {
  if (principal.isAdmin) return new Map()
  const asked = [...new Set([...keys].map(normaliseUuid))]
  const stands = await standsIn(db, asked, [undefined])
  const closed = asked.filter((key) =>
    stands.get(key)?.some((at) => !(at.trashed && placed.has(key)) && !mayOpenAt(principal, at)),
  )
  const nodes = new NodeRepository(db)
  const names = new Map<string, string>()
  for (const some of inChunks(closed))
    for (const row of await nodes.byKeys(some)) names.set(normaliseUuid(row.key), row.text ?? '')
  return new Map(closed.map((key) => [key, names.get(key) || key]))
}

/**
 * Story 908: what a recorded change holds that someone may not open, by name: where each item
 * stands in Main now, and where the change found and left it.
 */
export async function closedInChange(
  db: Db,
  principal: Principal,
  id: string,
  mayReadFile: (principal: Principal, path: string) => boolean,
): Promise<string[]> {
  if (principal.isAdmin) return []
  const rows = await new TransferRunRepository(db).changes(id)
  const items = await new ChangeRepository(db).itemsOf(id, { pages: true })
  return [
    ...new Set([
      ...(await closedItems(db, principal, rows, items)).values(),
      ...items
        .filter(({ kind, path }) => kind !== 'page' && !mayReadFile(principal, path))
        .map((item) => fileName(item.after ?? item.before, item.path)),
    ]),
  ]
}

/** The items a recorded change is not told to someone as holding, by key: those they may open now are. */
export async function hiddenInChange(
  db: Db,
  principal: Principal,
  rows: readonly TransferChange[],
  items: readonly ChangeItem[],
): Promise<Set<string>> {
  const closed = [...(await closedItems(db, principal, rows, items)).keys()]
  if (closed.length === 0) return new Set()
  const stands = await standsIn(db, closed, [undefined])
  return new Set(
    closed.filter(
      (key) => !stands.get(key)?.every((at) => !at.trashed && mayOpenAt(principal, at)),
    ),
  )
}

/** The items of a recorded change that someone may not open, each name by its key. */
async function closedItems(
  db: Db,
  principal: Principal,
  rows: readonly TransferChange[],
  items: readonly ChangeItem[],
): Promise<Map<string, string>> {
  if (principal.isAdmin) return new Map()
  const under = (prefix: string) =>
    items.flatMap((item) =>
      item.path.startsWith(prefix) ? [{ key: item.path.slice(prefix.length), item }] : [],
    )
  const parsed = <T>(text: string | null) => (text ? (JSON.parse(text) as T) : undefined)
  const gone = new Map(
    under(REMOVED_PAGE_PREFIX).flatMap(({ key, item }) => {
      const page = parsed<
        Pick<DocumentAggregate, 'parentKey' | 'variants'> & { kind?: ChangeKind }
      >(item.before)
      return page ? [[normaliseUuid(key), page] as const] : []
    }),
  )
  const parents = new Map<string, Set<string | null>>()
  const stood = (key: string, parent: string | null) => {
    const own = normaliseUuid(key)
    parents.set(own, (parents.get(own) ?? new Set()).add(parent && normaliseUuid(parent)))
  }
  for (const [key, page] of gone) stood(key, page.parentKey)
  const places = under(PLACE_PREFIX).flatMap(({ key, item }) =>
    [item.before, item.after].flatMap((text) => {
      const place = parsed<PagePlace>(text)
      return place ? [{ key, place }] : []
    }),
  )
  // One the change took out of the bin is judged by what it was in before, or by the bin.
  const fromBin = new Set<string>()
  for (const { key, place } of places) {
    const parent = place.trashed ? place.binnedFrom : place.parentKey
    if (parent === undefined) fromBin.add(normaliseUuid(key))
    else stood(key, parent)
  }

  const above = [...parents.values()].flatMap((each) => [...each].flatMap((key) => key ?? []))
  const chains = new Map<string, readonly string[]>()
  for (const some of inChunks(new Set(above))) {
    const nodes = await new NodeRepository(db).byKeys(some)
    const places = await nodePlaces(db, nodes)
    for (const node of nodes) chains.set(normaliseUuid(node.key), places.get(node.id)?.chain ?? [])
  }
  /** A parent's ancestors then itself; one deleted by the change too is read from what it kept. */
  const chainOf = (parent: string | null, seen: readonly string[] = []): readonly string[] => {
    if (!parent || seen.includes(parent)) return []
    return (
      chains.get(parent) ?? [
        ...chainOf(normaliseUuid(gone.get(parent)?.parentKey ?? '') || null, [...seen, parent]),
        parent,
      ]
    )
  }
  const kinds = new Map(
    rows.map((row) => [
      normaliseUuid(row.nodeKey),
      (row.kind === LIBRARY_FOLDER ? 'element' : row.kind) as ChangeKind,
    ]),
  )
  const keys = [
    ...rows.map((row) => row.nodeKey),
    ...[ACCESS_PREFIX, ORDER_PREFIX].flatMap((prefix) => under(prefix).map(({ key }) => key)),
  ].filter((key) => UUID.test(key))
  const kindOf = (key: string) => kinds.get(key) ?? gone.get(key)?.kind ?? 'document'
  const away = [...parents].filter(([key, places]) =>
    [...places].some(
      (parent) =>
        !mayOpenAt(principal, {
          kind: kindOf(key),
          chain: [...chainOf(parent), key],
          trashed: false,
        }),
    ),
  )
  const unknown = [...fromBin].filter(
    (key) => !mayOpenAt(principal, { kind: kindOf(key), chain: [key], trashed: true }),
  )
  const closed = new Set([...away.map(([key]) => key), ...unknown])
  const names = new Map<string, string | null>()
  for (const some of inChunks(closed))
    for (const node of await new NodeRepository(db).byKeys(some))
      names.set(normaliseUuid(node.key), node.text)
  return new Map([
    ...(await closedNames(db, principal, keys, parents)),
    ...[...closed].map(
      (key) => [key, names.get(key) || gone.get(key)?.variants[0]?.name || key] as const,
    ),
  ])
}

/** Why what holds these is not taken away by someone who may not open them. `what` as it is said. */
export const takeRefused = (what: string, closed: readonly string[]) => {
  const more = closed.length - 5
  const names = closed.slice(0, 5).map((each) => `"${each}"`)
  return {
    title: `You may not take ${what} from here`,
    detail: `It holds what you may not open: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
  }
}

/**
 * What a person may read of a workspace: the items they may open as it has them (story 893),
 * and of files, those of the sections they have. Someone not in it (story 416) must be able to
 * open an item in Main as well, which is what no workspace asks alone.
 */
function readsOf(
  db: Db,
  principal: Principal,
  workspace?: number,
  { inMain = workspace === undefined }: { inMain?: boolean } = {},
) {
  const known = new Map<string, boolean>()
  const learn = async (keys: Iterable<string>): Promise<void> => {
    const wanted = [...new Set([...keys].map(normaliseUuid))].filter((key) => !known.has(key))
    const stands = await standsIn(db, wanted, [...(inMain ? [undefined] : []), workspace])
    for (const key of wanted)
      known.set(
        key,
        (stands.get(key) ?? []).every((at) => mayOpenAt(principal, at)),
      )
  }
  const page = async (key: string): Promise<boolean> => {
    await learn([key])
    return known.get(normaliseUuid(key)) !== false
  }
  const keyIn = (o: object): string | undefined => {
    const key = (o as { key?: unknown }).key
    return typeof key === 'string' && UUID.test(key) ? key : undefined
  }
  const keysIn = (value: unknown): string[] => {
    if (!value || typeof value !== 'object') return []
    const key = Array.isArray(value) ? undefined : keyIn(value)
    return [...(key ? [key] : []), ...Object.values(value).flatMap(keysIn)]
  }
  /** Each item they may not open by its name and what was done to it, `hidden`, with no values. */
  const nameOnly = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(nameOnly)
    if (!value || typeof value !== 'object') return value
    const o = value as Record<string, unknown>
    const key = keyIn(o)
    if (!key || known.get(normaliseUuid(key)) !== false)
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, nameOnly(v)]))
    if (Array.isArray(o.fields))
      return { ...o, fields: o.fields.map(({ field }) => ({ field })), hidden: true }
    if (!('mine' in o && 'theirs' in o)) return o
    const { base: _base, mine: _mine, theirs: _theirs, ...rest } = o
    return { ...rest, hidden: true }
  }
  const item = async (value: unknown): Promise<boolean> => {
    if (!value || typeof value !== 'object') return true
    const o = value as Record<string, unknown>
    if (typeof o.key === 'string' && UUID.test(o.key) && !(await page(o.key))) return false
    if (typeof o.path === 'string' && fileRefusals(principal, { [o.path]: true }).length > 0)
      return false
    return true
  }
  async function hold(value: unknown): Promise<unknown> {
    await learn(keysIn(value))
    if (Array.isArray(value)) {
      const out = []
      for (const v of value) if (await item(v)) out.push(await hold(v))
      return out
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value)) out[k] = await hold(v)
      return out
    }
    return value
  }
  return {
    hold,
    /** All of `value`, but for the values of what they may not open (story 893). */
    async named(value: unknown): Promise<unknown> {
      const keys = keysIn(value)
      await learn(keys)
      return keys.some((key) => known.get(normaliseUuid(key)) === false) ? nameOnly(value) : value
    },
    /** A merge's plan with only the items they may open. */
    async plan(plan: MergePlan): Promise<MergePlan> {
      const keys = [
        ...plan.pages.map((p) => p.page.key),
        ...plan.pending.map((p) => p.pending.key),
        ...plan.conflicts.map((c) => c.key),
        ...plan.findings.map((f) => f.key),
      ]
      await learn(keys.filter((key) => key !== null))
      const may = (key: string | null) => key === null || known.get(normaliseUuid(key)) !== false
      return {
        ...plan,
        pages: plan.pages.filter((p) => may(p.page.key)),
        pending: plan.pending.filter((p) => may(p.pending.key)),
        conflicts: plan.conflicts.filter((c) => may(c.key)),
        findings: plan.findings.map((f) =>
          may(f.key)
            ? f
            : {
                ...f,
                name: HIDDEN_ITEM,
                says: f.says.replaceAll(`"${f.name}"`, () => HIDDEN_ITEM),
              },
        ),
      }
    },
    /** Whether the item with this key is one they may read; anything else is (story 662). */
    page,
    /** Whether the page at a path on the workspace's site is one they may read. */
    async path(
      workspace: { id: number; key: string },
      path: string,
      pageAt?: (
        workspace: { id: number; key: string },
        path: string,
      ) => Promise<string | undefined>,
    ): Promise<boolean> {
      const key = pageAt ? await pageAt(workspace, path) : undefined
      return key ? page(key) : true
    },
  }
}

/** Pages' places as permissions read them, by node: each one's ancestors' keys, then its own. */
export async function chainsOf(db: Db, nodeIds: Iterable<number>): Promise<Map<number, string[]>> {
  const idsOf = (path: unknown) =>
    String(path ?? '')
      .split(',')
      .map(Number)
      .filter((id) => id > 0)
  const paths = new Map<number, number[]>()
  for (const some of inChunks(new Set(nodeIds)))
    for (const row of await db.q
      .selectFrom('node')
      .select(['id', 'path'])
      .where('id', 'in', some)
      .execute())
      paths.set(Number(row.id), idsOf(row.path))
  const keys = new Map<number, string>()
  for (const some of inChunks(new Set([...paths.values()].flat())))
    for (const row of await db.q
      .selectFrom('node')
      .select(['id', 'unique_id'])
      .where('id', 'in', some)
      .execute())
      keys.set(Number(row.id), normaliseUuid(String(row.unique_id)))
  return new Map([...paths].map(([id, ids]) => [id, ids.flatMap((each) => keys.get(each) ?? [])]))
}

/** The kind a node is, by its object type; undefined for one nobody changes in a workspace. */
export const KIND_OF: Record<string, ChangeKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.ElementContainer]: 'element',
  [ObjectTypes.DocumentBlueprint]: 'blueprint',
  [ObjectTypes.WorkspaceDocumentBlueprint]: 'blueprint',
  [ObjectTypes.DocumentBlueprintContainer]: 'blueprint',
}

const KIND_WORDS: Record<ChangeKind, string> = {
  document: 'page',
  media: 'media item',
  element: 'Library item',
  blueprint: 'blueprint',
}

/** A field a conflict is about, with its two values. */
type SettledField = Pick<ScheduledConflict, 'kind' | 'key' | 'field' | 'name' | 'mine' | 'theirs'>

/** Story 679: a page or a file a workspace changed, as *Update from Main* names it. */
interface UpdatedPage {
  page: string
  kind: ChangeKind
  nodeId: number
  name: string
}
type UpdatedItem = UpdatedPage | { path: string; name: string }
const isUpdatedPage = (item: UpdatedItem): item is UpdatedPage => 'page' in item

export const asKind = (kind: string | undefined): ChangeKind | undefined =>
  kind === 'document' || kind === 'media' || kind === 'element' || kind === 'blueprint'
    ? kind
    : undefined

/** Story 793: who may not publish a workspace's pages is told which: "You can't publish News or Events". */
export const cannotPublish = (names: readonly string[]) => {
  const each = [...new Set(names)]
  const last = each.at(-1) ?? ''
  return `You can’t publish ${each.length > 1 ? `${each.slice(0, -1).join(', ')} or ${last}` : last}`
}

/** The pages of a plan that go, or stand elsewhere, by themselves and not with one above them. Pure. */
const placedApart = (pending: MergePlan['pending'], workspace?: number): ReadonlySet<string> =>
  new Set(
    pending.flatMap(({ pending: { kind, key } }) =>
      // What a workspace has moved is read where it has it; an undo's moves are in its plan alone.
      key && (kind === 'trash' || kind === 'delete' || (kind === 'move' && workspace === undefined))
        ? [normaliseUuid(key)]
        : [],
    ),
  )

/** What a plan deletes along with a page that the person may not (story 1250). */
async function belowRefusals(
  db: Db,
  principal: Principal,
  { pending }: MergePlan,
  workspace?: number,
): Promise<string[]> {
  const apart = placedApart(pending, workspace)
  const out: string[] = []
  for (const { pending: gone } of pending) {
    if ((gone.kind !== 'trash' && gone.kind !== 'delete') || gone.key === null) continue
    if ((asKind(gone.objectKind) ?? 'document') !== 'document') continue
    const lacked = await lackedBelow(db, principal, gone.key, { workspace, apart })
    if (lacked > 0)
      out.push(
        `You may not delete ${lacked} ${lacked === 1 ? 'page' : 'pages'} below "${gone.name}".`,
      )
  }
  return out
}

/** Whether publishing a page changes who may see it, or makes one with a rule it wasn't copied with. Pure. */
const ruleChanged = (
  page: PageMergePlan['page'],
  take: PageMergePlan['take'],
  kept: RuleKept['access'] | undefined,
): boolean => {
  const access = take.find((f) => f.field === '@access')
  if (!access) return page.made && kept !== undefined
  if (kept) return !sameValue(access.mine, kept)
  // A copy may keep the rule it was copied with (story 1010).
  return !(page.made && sameValue(access.mine ?? null, page.ruleCopied ?? null))
}

/** The languages publishing a page changes. Pure. */
const languagesOf = ({
  take,
  publish,
  unpublish,
}: Pick<PageMergePlan, 'take' | 'publish' | 'unpublish'>): string[] => [
  ...new Set([
    ...take.flatMap((f) => (f.value?.culture ? [f.value.culture] : [])),
    ...take.flatMap((f) => (f.field.startsWith('@name:') ? [f.field.slice(6)] : [])),
    ...(publish?.cultures ?? []),
    ...(unpublish?.cultures ?? []),
  ]),
]

/**
 * What a merge would do that the person could not do directly (stories 380, 650): each
 * change asks what the same change made directly asks, of its own kind: its area, its
 * start place, its verbs and, for a page, its languages. Schedules need Publish; a staged
 * change's folders need Create where they are made. `approved` (story 665): what covering
 * workflows approve of a workspace sent for approval, which then needs no Publish or
 * Unpublish, its schedules included. `reviewed` (story 1340): what others wrote asks for
 * Publish and not for writing it.
 */
export async function mergeRefusals(
  db: Db,
  principal: Principal,
  plan: MergePlan,
  workspace?: Pick<Workspace, 'id' | 'stagedChanges'> & Partial<Workspace>,
  asked: {
    approved?: ApprovedActs
    /** Story 833: where a node counts as standing, as one in the bin does where it came from. */
    chains?: ReadonlyMap<number, string[]>
    reviewed?: boolean
  } = {},
): Promise<string[]> {
  const out: string[] = []
  // Story 1151: the right to restore is all that a restore asks, while its change does nothing else.
  const restores = workspace && (await restoreRefusal(db, principal, workspace, plan))
  if (restores) return restores.refusal ? [restores.refusal] : []
  const approves = (key: string, act: 'publish' | 'unpublish') =>
    asked.approved?.get(normaliseUuid(key))?.has(act) === true
  const nodes = new NodeRepository(db)
  const filed = (workspace?.stagedChanges ?? []).flatMap((c) => c.filed ?? [])
  const drafts = (workspace?.stagedChanges ?? []).flatMap((c) => c.drafts ?? [])
  const binned = (workspace?.stagedChanges ?? []).flatMap((c) => c.foldersBinned ?? [])
  const foldersMade = (workspace?.stagedChanges ?? []).flatMap((c) => c.foldersMade ?? [])
  const byKey = new Map<
    string,
    { id: number; objectType: string | null; name: string; trashed: boolean }
  >()
  for (const key of new Set([
    ...filed.flatMap((f) => [f.key, ...f.folders.map((d) => d.key)].map(normaliseUuid)),
    ...drafts.map((d) => normaliseUuid(d.key)),
    ...binned.map((f) => normaliseUuid(f.key)),
    ...foldersMade.flatMap((f) => [f.key, f.parentKey ?? f.key].map(normaliseUuid)),
  ])) {
    const node = await nodes.byKey(key)
    if (node)
      byKey.set(key, {
        id: node.id,
        objectType: node.objectType,
        name: node.text ?? '',
        trashed: node.trashed,
      })
  }
  const chains = await chainsOf(db, [
    ...plan.pages.map(({ page }) => page.nodeId),
    ...plan.pending.flatMap(({ pending }) => [pending.nodeId, pending.targetParentId ?? 0]),
    ...[...byKey.values()].map((n) => n.id),
  ])
  const chainOf = (nodeId: number) => asked.chains?.get(nodeId) ?? chains.get(nodeId) ?? []
  const may = (kind: ChangeKind, nodeId: number, acts: readonly ChangeAct[]) =>
    mayChangeAt(principal, kind, chainOf(nodeId), acts)

  // Story 1119: an undo puts back who could see a page, which asks nothing while it is just that.
  const { rules, binned: toBin } = workspace
    ? await new ChangeSourceRepository(db).givenBackBy(workspace.id)
    : { rules: [], binned: [] }
  const ruleKept = new Map(rules.map(({ key, access }) => [normaliseUuid(key), access]))
  // Story 793: publishing a workspace publishes each page that goes live with it.
  const unpublishable: string[] = []
  const byOthers =
    workspace && asked.reviewed
      ? await writtenByOthers(db, workspace, plan.pages, (await userIdOf(db, principal)).userId)
      : undefined
  for (const { page, name, take, publish, unpublish } of plan.pages) {
    const kind = asKind(page.kind)
    if (!kind) continue
    const acts = writingAsked(
      {
        made: page.made,
        written: take.some((f) => f.field !== '@access'),
        access: ruleChanged(page, take, ruleKept.get(normaliseUuid(page.key))),
        publishes: !!publish,
        unpublishes: !!unpublish,
        byOthers: byOthers?.has(page.nodeId) === true,
      },
      (act) => may(kind, page.nodeId, [act]),
    )
    if (publish && !approves(page.key, 'publish') && !may(kind, page.nodeId, ['publish']))
      unpublishable.push(name)
    if (unpublish && !approves(page.key, 'unpublish')) acts.push('unpublish')
    if (!may(kind, page.nodeId, acts))
      out.push(`You may not make these changes to the ${KIND_WORDS[kind]} "${name}".`)
    if (!hasCultureAccess(principal, languagesOf({ take, publish, unpublish })))
      out.push(`"${name}" changes a language you do not work in.`)
  }
  if (unpublishable.length > 0) out.unshift(cannotPublish(unpublishable))
  for (const { kind: of, name, chain, cultures } of toBin) {
    const kind = asKind(of)
    if (!kind) continue
    if (!mayChangeAt(principal, kind, chain, ['create', 'delete']))
      out.push(`You may not make these changes to the ${KIND_WORDS[kind]} "${name}".`)
    if (!hasCultureAccess(principal, cultures))
      out.push(`"${name}" changes a language you do not work in.`)
  }

  const ACT = { move: 'move', sort: 'sort', trash: 'delete', delete: 'delete' } as const
  for (const { pending } of plan.pending) {
    if (pending.kind === 'gone' || pending.kind === 'orphaned' || pending.key === null) continue
    const kind = asKind(pending.objectKind) ?? 'document'
    let allowed = may(kind, pending.nodeId, [ACT[pending.kind]])
    if (allowed && pending.kind === 'move' && pending.targetParentId !== null)
      allowed = may(kind, pending.targetParentId, ['into'])
    if (!allowed)
      out.push(
        `You may not ${pending.kind === 'sort' ? 'reorder' : pending.kind} the ${KIND_WORDS[kind]} "${pending.name}".`,
      )
  }

  out.push(...(await belowRefusals(db, principal, plan, workspace?.id)))

  // Story 1076: a draft saved beside what goes live, as saving it in Main asks.
  for (const draft of drafts) {
    const node = byKey.get(normaliseUuid(draft.key))
    const kind = asKind(draft.kind)
    if (!node || !kind) continue
    if (!may(kind, node.id, ['update']))
      out.push(
        `You may not save the draft of the ${KIND_WORDS[kind]} "${node.name}", which comes beside what goes live.`,
      )
    else if (!hasCultureAccess(principal, draftLanguages(draft)))
      out.push(
        `The draft of "${node.name}", which comes beside what goes live, changes a language you do not work in.`,
      )
  }

  for (const folder of binned) {
    const node = byKey.get(normaliseUuid(folder.key))
    if (node && !node.trashed && !may('element', node.id, ['delete']))
      out.push(`You may not delete the folder "${node.name}".`)
  }

  for (const { key, kind, name, parentKey } of foldersMade) {
    if (byKey.has(normaliseUuid(key))) continue
    const into = parentKey === null ? undefined : byKey.get(normaliseUuid(parentKey))
    // One going in another that is made is judged with that one.
    if (parentKey !== null && !into) continue
    if (!(into ? may(kind, into.id, ['create']) : mayChangeAt(principal, kind, [], ['create'])))
      out.push(`You may not make the folder "${name}".`)
  }

  // Story 616: the folders a staged change files its items in, made where Main lacks them.
  for (const item of filed) {
    const kind = item.kind
    let parent: number | null = null
    let missing = false
    for (const folder of item.folders) {
      const here = byKey.get(normaliseUuid(folder.key))
      if (folder.here && (!here || here.trashed)) continue
      if (!here) {
        missing = true
        break
      }
      parent = here.id
    }
    if (!missing) continue
    const allowed =
      parent === null ? mayChangeAt(principal, kind, [], ['create']) : may(kind, parent, ['create'])
    if (!allowed) {
      const name = byKey.get(normaliseUuid(item.key))?.name || item.key
      out.push(`You may not make the folders the ${KIND_WORDS[kind]} "${name}" is filed in.`)
    }
  }
  return out
}

/** Story 677: the tree each area of file is listed in, as a Changes row says where it is. */
const FILE_PLACES: Partial<Record<ReturnType<typeof areaOfFile>, string>> = {
  type: 'Types',
  form: 'Forms',
  workflow: 'Workflows',
  dictionary: 'Dictionary',
  settings: 'Settings',
  mediaAccess: 'Settings',
  language: 'Languages',
}

/** Where a file is listed in the back office, by its key; empty where it is in no tree. Pure. */
function filePlace(key: string): string {
  const area = areaOfFile(key)
  // Story 722: an action module is listed in Components' Actions row.
  if (isActionPath(key)) return 'Actions'
  if (key.startsWith('components/routes/')) return 'Routes'
  if (key.startsWith('components/middleware/')) return 'Middleware'
  if (area === 'code')
    return key.startsWith('stylesheets/')
      ? 'Stylesheets'
      : key.startsWith('scripts/')
        ? 'Scripts'
        : isPublicFileKey(key)
          ? 'Public files'
          : 'Templates'
  return FILE_PLACES[area] ?? ''
}

/** The areas whose files are code, which a lock on the site's code keeps as they are (story 653). */
export const CODE_FILE_AREAS = new Set<ReturnType<typeof areaOfFile>>([
  'code',
  'type',
  'form',
  'workflow',
])

const AREA_REFUSALS: Record<ReturnType<typeof areaOfFile>, string> = {
  type: 'You may not change the site’s types.',
  memberType: 'You may not change the site’s member types.',
  code: 'You may not change the site’s templates, actions, routes, middleware, stylesheets, scripts or public files.',
  form: 'You may not change the site’s forms.',
  workflow: 'You may not change the site’s approval workflows.',
  language: 'You may not change the site’s languages.',
  dictionary: 'You may not change the dictionary.',
  webhook: 'You may not change the site’s webhooks.',
  settings: 'You may not change the site’s settings.',
  mediaAccess: 'You may not change who may see media.',
  siteCode: 'Publishing a change to the site’s own code needs "Install code on this site".',
  admin: 'Only an administrator publishes a change to the site’s settings file or user groups.',
  tableRows: 'Only an administrator publishes a change to the site’s own tables.',
}

/**
 * What a workspace's files ask of the person merging them (stories 376, 377, 650): what
 * changing each directly would, by its area. A site's own table rows come in with a staged
 * change, which Apply changes covers, and otherwise only with an administrator.
 */
export function fileRefusals(
  principal: Principal,
  writes: Record<string, unknown>,
  staged = false,
): string[] {
  const areas = new Set(Object.keys(writes).map(areaOfFile))
  const out: string[] = []
  for (const area of areas) {
    const allowed =
      area === 'tableRows' ? staged || principal.isAdmin : mayChangeArea(principal, area)
    if (!allowed) out.push(AREA_REFUSALS[area])
  }
  return out
}

/** The same of all a publish writes, with the languages it deletes from Main (story 888). */
const planRefusals = (
  principal: Principal,
  plan: Pick<FileMergePlan, 'writes' | 'languages'>,
  staged: boolean,
): string[] => [
  ...fileRefusals(principal, plan.writes, staged),
  ...languageRefusals(principal, plan.languages),
]

/**
 * Story 460: each group a rule the merge takes names that the site has not got: the rule
 * goes in, and nobody is in the group here until someone is. None when the groups can't be read.
 */
async function groupNotes(
  plan: MergePlan,
  memberGroups: (() => Promise<readonly string[]>) | undefined,
  heldAt?: string,
): Promise<Array<{ key: string; name: string; group: string; says: string }>> {
  const rules = plan.pages.flatMap((p) => {
    const rule = p.take.find((f) => f.field === '@access')?.mine as
      | { memberGroups?: string[] }
      | null
      | undefined
    return rule?.memberGroups?.length ? [{ page: p, groups: rule.memberGroups }] : []
  })
  if (rules.length === 0 || !memberGroups) return []
  const known = await memberGroups().catch(() => undefined)
  // Story 494: the site holding the members did not answer: said once, for every such page.
  if (!known) {
    const first = rules[0]
    return heldAt && first
      ? [
          {
            key: first.page.page.key,
            name: first.page.name,
            group: first.groups[0] ?? '',
            says: groupsNotLookedUp(
              heldAt,
              rules.map((r) => r.page.name),
            ),
          },
        ]
      : []
  }
  const here = new Set(known)
  return rules.flatMap(({ page, groups }) =>
    groups
      .filter((g) => !here.has(g))
      .map((group) => ({
        key: page.page.key,
        name: page.name,
        group,
        says: heldAt
          ? groupLackingAt(heldAt, page.name, group)
          : `"${page.name}" is for members of "${group}", a group this site does not have: nobody here is in it until someone is.`,
      })),
  )
}

/** Story 971: what each answer was given against, as whoever gives it says. */
const againstOf = (asked: unknown): Record<string, unknown> =>
  asked && typeof asked === 'object' ? { ...asked } : {}

/** A merge's plan as its routes answer it. */
const planView = (plan: MergePlan) => ({
  pages: plan.pages.map((p) => ({
    key: p.page.key,
    name: p.name,
    made: p.page.made,
    changes: p.take.map((f) => fieldWords(f.field)),
    publish: p.publish,
    unpublish: p.unpublish,
    kind: p.page.kind,
    // Story 793: what stays down.
    stays: p.stays,
    ...(p.stays && p.page.made ? { arrives: true as const } : {}),
  })),
  pending: plan.pending.map((p) => ({
    key: p.pending.key,
    id: p.pending.nodeId,
    name: p.pending.name,
    kind: p.pending.kind,
    ...(p.conflict ? { conflict: p.conflict } : {}),
  })),
  conflicts: plan.conflicts.map((c) => ({
    ...c,
    words: fieldWords(c.field),
    against: shownAs(c.mine, c.theirs),
  })),
  // Story 730: conflicts with its copy on another site, named for it.
  ...(plan.linked
    ? {
        linked: plan.linked.map((c) => ({
          ...c,
          against: shownAs(c.mine, c.theirs),
          ...(c.field === undefined ? {} : { words: fieldWords(c.field) }),
        })),
      }
    : {}),
  findings: plan.findings,
})

/** What was moved to another workspace was saved in the first meanwhile, so it stays there (story 1042). */
class ChangedMeanwhile extends Error {
  constructor(name: string) {
    super(`${name} was changed meanwhile, so it stays here.`)
  }
}

/**
 * The workspace routes, under `<plugin>/api/workspaces`: `GET /` lists yours,
 * or every one for an administrator with `?all=true`; `POST / { name }` opens
 * one; `GET`, `PATCH { name }` and `DELETE /{key}`; `POST /{key}/members
 * { userKey }` and `DELETE /{key}/members/{userKey}`; `GET /{key}/changes`.
 * Merging (story 380): `GET /{key}/merge` says what it would do; `POST /{key}/merge
 * { accept, rehearse }` does it; `POST /{key}/conflicts { page, answers }` answers
 * a page's conflicts in the workspace; `DELETE /{key}/pending/{id}` drops a move,
 * reorder or delete, or a marker, so it does not go; `GET /{key}/beneath/{page}` says how
 * many pages a delete takes with one made there; `POST /merge { workspaces }`
 * merges several as one; `GET /mine` says whether the caller may work in workspaces.
 */
export function createWorkspacesApi(
  db: Db,
  options: {
    /** Story 841: the workspace the browser's preview shows, once it is no longer theirs to see. */
    previewGone?: (request: Request) => Promise<string | undefined>
    merge?: () => WorkspaceMerging
    /** Story 849: what is said of the items rejected. */
    comments?: () => PageComments
    nodeState?: NodeSchemaState
    /** Story 460: the member groups a rule may name here. */
    memberGroups?: () => Promise<readonly string[]>
    /** Story 494: the site that holds the members, where another does. */
    membersHeldAt?: () => string | undefined
    /** Story 388: the site takes its content only by a change; where it is edited. */
    locked?: () => boolean
    /** Story 386: the diff, conflicts and checks a command line asks for. */
    checks?: () => WorkspaceChecks
    editedAt?: () => string | null
    schema?: () => WorkspaceSchema | undefined
    /** Whether the host delivers the site's own code, so no workspace holds any (story 1220). */
    codeFromHost?: () => boolean
    /** The largest public file it takes, in bytes, or all of a workspace's together (story 1221). */
    maxUploadBytes?: () => number
    /** Renders one page with the workspace's views (story 377). */
    render?: (
      workspace: { id: number; key: string },
      path: string,
      mayRead?: (key: string) => Promise<boolean>,
    ) => Promise<unknown>
    /** Story 416: the page at a path on a workspace's site, to hold a reader to their access. */
    pageAt?: (workspace: { id: number; key: string }, path: string) => Promise<string | undefined>
    /** Told when a workspace is merged or discarded, for what is held for it. */
    onClosed?: (key: string) => void
    /**
     * Story 734: a person cleared their temporary records in a workspace, made in these visits;
     * story 733 ends a session started there as one of them, and what else the visits kept.
     */
    onScratchCleared?: (workspace: string, visits: readonly string[]) => Promise<void> | void
    /** Story 738: whether the site has a shop, whose checkouts make temporary orders. */
    shop?: boolean
    /** The files a discarded workspace's values named, for those nothing else does to go (story 390). */
    onDiscardedFiles?: (urls: string[]) => void
    /** A member's way into the workspace's site (story 379): a link with a single-use token. */
    open?: (
      workspace: { key: string },
      principal: Principal,
      path: string,
      request: Request,
      /** Story 401: an administrator who is not in it, reading it because they asked to. */
      asAdministrator?: boolean,
    ) => Promise<string | undefined>
    /** Links for someone else to look at the workspace's site (story 379). */
    links?: () => {
      maxDays(): number
      make(
        workspace: { id: number; key: string },
        principal: Principal,
        days: number,
        request?: Request,
      ): Promise<{ id: number; url: string; expiresAt: string }>
      list(workspaceId: number): Promise<
        Array<{
          id: number
          madeBy: string
          expiresAt: Date
          withdrawnAt: Date | null
          createdAt: Date
        }>
      >
      withdraw(workspaceId: number, id: number): Promise<boolean>
    }
    /** Story 447: Main, answering the same routes under the key `shared`. */
    shared?: () => SharedRoutes | undefined
    /** Story 458: changes moved between sites, for a staged workspace's send-back. */
    changes?: () => Pick<ChangeTransfer, 'sendBack' | 'lastChanges'> | undefined
    /** Story 730: a workspace linked to its copy on another site. */
    linked?: () => LinkedWorkspaces | undefined
    /** Story 458: whether someone may take changes from this site, as a send-back does. */
    mayPull?: (principal: Principal) => boolean
    /**
     * Story 650: whether someone may apply a staged change, as the remote asks; story 661:
     * required, so `CROMBOLO_APPLY_CHANGES_BY=exchange` holds here too.
     */
    mayApplyChanges: (principal: Principal) => boolean
    /** Story 543: asked before each write; refuses a content write on a locked site. */
    gate?: Gate
    /** Story 664: the approval engine a workspace sent for approval goes through. */
    approvals?: () => Approvals | undefined
    /** Story 672: whether an administrator may publish without approval here. */
    withoutApproval?: () => boolean
    /** Story 672: the approvers an administrator's publish without approval passed over, told. */
    tell?: (told: Told) => Promise<void>
    /** Story 787: whoever sent and held a workspace, told it is approved and ready to merge. */
    tellReady?: (ready: ReadyToMerge) => Promise<void>
    /** Story 1138: what e-mails whoever asked for a publish. */
    askerEmail?: () => TellOptions
    /** Story 788: whoever scheduled a workspace, told it can't be, or was not, published. */
    tellGoLive?: (told: GoLiveTold) => Promise<void>
    /** Story 788: the files of a publish a server stopped in, put right. */
    recoverPublishes?: () => Promise<unknown>
    /** Story 676: an approval webhook was written to the outbox: send it soon. */
    nudgeEvents?: () => void
    /** Story 695: why this person may not send or merge a locked staged workspace, if not. */
    mayStage?: (
      principal: Principal,
      workspace: Workspace,
      /** Its importer publishes it at once, as it is imported. */
      publishesOwn?: boolean,
    ) => Promise<string | undefined>
    /** Story 785: the page operations of Main, or of a workspace, for the publishing request. */
    documents?: (workspace?: Workspace, toAsk?: boolean) => DocumentOperations | undefined
    /** Story 793: a workspace's Library operations, for bringing an item back. */
    elements?: (workspace: Workspace) => ElementOperations | undefined
    /** Story 855: hides the personal details in a table's rows from whoever may not see them. */
    personal?: PersonalDetailsGuard
  },
) {
  const shownTo = async (principal: Principal, answer: Response): Promise<Response> =>
    options.personal ? options.personal.answered(principal, answer) : answer
  const mayWriteText = (principal: Principal, path: string) =>
    options.personal?.mayWrite(principal, path) ?? true
  const workspaces = new WorkspaceRepository(db)
  const mayApply = options.mayApplyChanges
  const NOBODY_ASKING: Client = { ipAddress: null, forwardedFor: null, source: 'job' }

  /** Whether this person may take the time off one that has one. */
  const mayUnschedule = (workspace: Workspace, principal: Principal): boolean =>
    !workspace.release && (principal.isAdmin || mayMergeOpen(workspace, principal, mayApply))

  const audit = (
    by: Principal,
    action: string,
    workspace: { key: string; name: string },
    detail: string,
    client: Client,
  ) =>
    recordAudit(db, {
      category: 'content',
      action,
      source: client.source ?? 'request',
      userKey: by.id,
      userName: by.name,
      entityType: 'Workspace',
      entityKey: workspace.key,
      entityName: workspace.name,
      detail,
      ipAddress: client.ipAddress,
      forwardedFor: client.forwardedFor,
    })

  const nameOf = (body: Record<string, unknown>): string | undefined => {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    return name.length > 0 && name.length <= 255 ? name : undefined
  }

  /** Why Main would not take a workspace's files, in words for this person. */
  const refusalsTold = async (
    { refusals, inUse = [] }: Pick<FileMergePlan, 'refusals' | 'inUse'>,
    reader: Principal,
    workspace: number,
  ): Promise<string[]> => [
    ...refusals,
    ...(await Promise.all(inUse.map((one) => typeKeptTold(db, reader, one, workspace)))),
  ]

  /** All a workspace holds, as `ownRefusals` weighs it. */
  const seenOf = async (merging: WorkspaceMerging, one: Workspace) => ({
    plan: await merging.preview(one),
    files: await options.schema?.()?.plan(one.id),
  })

  /** What of a workspace no workflow covers this person may not change. */
  const ownRefusals = async (
    merging: WorkspaceMerging,
    one: Workspace,
    principal: Principal,
    seen?: Awaited<ReturnType<typeof seenOf>>,
    reviewed = true,
  ): Promise<string[]> => {
    const { plan, files } = seen ?? (await seenOf(merging, one))
    const own = await mergeRefusals(db, principal, plan, one, { reviewed })
    // Its files need what saving them directly would (stories 376, 377, 650).
    if (files) own.push(...planRefusals(principal, files, !!one.stagedChanges))
    return own
  }

  /**
   * Story 1148: whether someone may do all that a change with no workspace does, as each item
   * stands now: open it, and make each change to it themselves.
   */
  const mayDoAll = async (one: Workspace, principal: Principal): Promise<boolean> => {
    const merging = options.merge?.()
    if (!merging || !hasSection(principal, 'site')) return false
    if (one.stagedChanges && !mayApply(principal)) return false
    const files = new WorkspaceFileRepository(db)
    if ((await files.leftBehind(one.id)).length > 0) return false
    const changedFiles = (await files.changes(one.id)).map(({ path }) => path)
    const changes = await workspaces.changes(one.id)
    if (changes.length + changedFiles.length === 0 && !(await holdsAnything(db, one.id)))
      return false
    // What is gone from Main has no place left to ask the right at.
    if (changes.some(({ kind }) => kind === 'gone' || kind === 'orphaned')) return false
    if (
      fileRefusals(
        principal,
        Object.fromEntries(changedFiles.map((path) => [path, true])),
        !!one.stagedChanges,
      ).length > 0 ||
      (await closedIn(db, principal, one, options.personal?.mayWrite)).length > 0 ||
      (await ownRefusals(merging, one, principal, undefined, false)).length > 0
    )
      return false
    // A part that would change nothing now, or that Main changed since, asks nothing above.
    const { pages, conflicts } = await merging.preview(one)
    const unasked = pages.filter(
      ({ page, take, publish, unpublish }) =>
        (take.length === 0 && !publish && !unpublish) ||
        conflicts.some((c) => sameKey(c.key, page.key)),
    )
    const chains = await chainsOf(
      db,
      unasked.map(({ page }) => page.nodeId),
    )
    return unasked.every(({ page }) => {
      const kind = asKind(page.kind)
      const fields = conflicts.filter((c) => sameKey(c.key, page.key)).map((c) => c.field)
      const acts: ChangeAct[] = [
        'update',
        ...(fields.includes('@access') ? ['access' as const] : []),
      ]
      return !!kind && mayChangeAt(principal, kind, chains.get(page.nodeId) ?? [], acts)
    })
  }

  /**
   * A workspace as someone acts in it: a change with no workspace as theirs too, where they may do
   * all it does; and one of those they were asked to publish (story 1138), while that waits.
   */
  const acting = async (one: Workspace, principal: Principal): Promise<Workspace> => {
    const theirs = await actingIn(one, principal)
    return !mayUse(theirs, principal) && asking.isTold(principal, one)
      ? { ...theirs, askedOf: normaliseUuid(principal.id) }
      : theirs
  }

  const actingIn = async (one: Workspace, principal: Principal): Promise<Workspace> =>
    one.changeOnly &&
    one.state === 'open' &&
    !mayUse(one, principal) &&
    (principal.isAdmin || (await mayDoAll(one, principal)))
      ? { ...one, actsFor: normaliseUuid(principal.id) }
      : one

  /** Story 1138: what a merge does with the requests to publish these: as it runs, and once it has. */
  const endingAsks = (
    chosen: readonly Workspace[],
    by: { id: string; name: string },
    note: string | null = null,
  ) => {
    const told: Array<AskerTold | undefined> = []
    return {
      run: {
        still: async (tx: Db) => {
          for (const { asks } of chosen) {
            const ended = asks && (await asking.still(tx, asks))
            if (ended) return ended
          }
          return undefined
        },
        closing: async (tx: Db, change: { key: string }) => {
          for (const one of chosen)
            told.push(
              await asking.end(tx, one, by, { state: 'merged', changeKey: change.key, note }),
            )
        },
      },
      mail: async () => {
        for (const one of told) await asking.mail(one)
      },
    }
  }

  /** Merges one workspace or several as one, as `principal`, auditing each. */
  const mergeNow = async (
    merging: WorkspaceMerging,
    chosen: readonly Workspace[],
    principal: Principal,
    asked: Record<string, unknown>,
    client: Client,
    /** Story 1117: when what one puts up comes down again; as each has it otherwise. */
    until?: WorkspaceUntil | null,
  ): Promise<Response> => {
    for (const one of chosen)
      if (!mayMerge(one, principal, mayApply))
        return refused(
          one.stagedChanges
            ? `Applying "${one.name}" needs "Apply changes from another copy of the site".`
            : `You may not publish "${one.name}".`,
          403,
        )
    for (const one of chosen)
      if (one.release)
        return refused(
          chosen.length > 1
            ? `"${one.name}": ${inReleaseWords(one.release)}`
            : inReleaseWords(one.release),
          409,
        )
    if (
      chosen.some(
        (one) => until === undefined && (one.until?.at.getTime() ?? Infinity) <= Date.now(),
      )
    )
      return refused(UNTIL_SAID.past, 400)
    // Story 664: what a workflow covers reaches Main only by being sent for approval.
    const stored = await readWorkflows(db)
    for (const one of chosen)
      if (await coveredByWorkflow(one, stored))
        return refused(chosen.length > 1 ? `In "${one.name}": ${COVERED}` : COVERED, 409)
    const accepted = [
      ...(Array.isArray(asked.accept)
        ? asked.accept.filter((a): a is string => typeof a === 'string')
        : []),
      // Story 788: what was accepted as it was scheduled, which nothing has changed since.
      ...chosen.flatMap((one) => one.goLive?.accepted ?? []),
    ]
    const refusals: string[] = []
    for (const one of chosen) {
      if ((await new WorkspaceFileRepository(db).leftBehind(one.id)).length > 0)
        return json(
          {
            message: LEFT_BEHIND.title,
            refusals: [
              chosen.length > 1 ? `In "${one.name}": ${LEFT_BEHIND.detail}` : LEFT_BEHIND.detail,
            ],
          },
          409,
        )
      const own = await ownRefusals(merging, one, principal)
      for (const refusal of own)
        refusals.push(chosen.length > 1 ? `In "${one.name}": ${refusal}` : refusal)
    }
    if (refusals.length > 0)
      return json({ message: 'You may not make every change it holds.', refusals }, 403)
    // Story 383: the changes from other sites it holds are applied by it, each recorded once.
    const staged = chosen.flatMap((one) => one.stagedChanges ?? [])
    const appliedChanges = appliedWith(staged)
    const publishing = accepted.includes(ACCEPT_SCHEDULED)
      ? goingAhead
      : <T>(work: () => T): T => work()
    const ending = endingAsks(chosen, principal, noteAsked(asked.note))
    const outcome = await publishing(async () =>
      merging.run(chosen, principal, {
        seesAll,
        ...ending.run,
        accepted,
        rehearse: asked.rehearse === true,
        ...(await userIdOf(db, principal)),
        ...(appliedChanges.length > 0 ? { appliedChanges } : {}),
        ...(chosen.length === 1 ? { changeKey: changeKeyOf(chosen[0] as Workspace) } : {}),
        ...(until === undefined ? {} : { until }),
        made: async (made) => {
          for (const one of chosen) options.onClosed?.(one.key)
          await ending.mail()
          await untils.makeDue()
          afterWrite(() => void goLive.recheckOthers())
          const together =
            chosen.length > 1 ? ` with ${chosen.map((w) => `"${w.name}"`).join(', ')}` : ''
          for (const one of chosen)
            await audit(
              principal,
              'Publish',
              one,
              `Published "${one.name}"${together}: ${made.merged.length} page(s), ${made.done.length} move(s) or delete(s)${namesSaid(made.warnings)}`,
              client,
            )
        },
      }),
    ).catch(async (thrown: unknown) => {
      const error = asRequestRefused(thrown)
      // Main's definitions refused the merged ones as it ran: nothing was written.
      if (!(error instanceof FileMergeRefused || error instanceof RequestRefused)) throw error
      const plan = await merging.preview(chosen[0] as Workspace, principal, seesAll)
      return { ok: false as const, blockers: [error.message], plan }
    })
    if (!outcome.ok)
      return json(
        {
          message: 'It cannot be published as it is.',
          blockers: outcome.blockers,
          ...(await toMember(principal, chosen, planView(outcome.plan))),
        },
        409,
      )
    return json(publishedAs(outcome))
  }

  /** Story 739: the names a merge's pages could not have, for its audit. */
  const namesSaid = (warnings: readonly string[] | undefined) =>
    warnings ? `. ${warnings.join(' ')}` : ''

  /** What this person may not change of a workspace merged on its approval, as a merge says it. */
  const approvedRefusals = async (
    merging: WorkspaceMerging,
    one: Workspace,
    principal: Principal,
    run: {
      skipped?: readonly string[]
      approvedBy?: readonly StoredWorkflow[]
      imported?: boolean
    },
  ): Promise<string[]> => {
    // Story 695: while it is locked, an import's rights stand in for each change's own.
    if (one.stagedAsCame && options.mayStage) {
      const refused = await options.mayStage(principal, one, run.imported === true)
      return refused ? [refused] : []
    }
    const plan = await merging.preview(one, principal)
    const approved = approvedActs(
      await workspaceCoverage(db, one, plan, run.approvedBy),
      run.skipped,
    )
    const refusals = await mergeRefusals(db, principal, plan, one, { approved, reviewed: true })
    const schema = options.schema?.()
    if (schema)
      refusals.push(...planRefusals(principal, await schema.plan(one.id), !!one.stagedChanges))
    return refusals
  }

  /**
   * Story 664: a workspace sent for approval: rehearsed as a merge by its sender as it is
   * sent, and merged as them, approved, at the last approval. Story 665: both times without
   * Publish or Unpublish for what its covering workflows approve.
   */
  const checkedMerge = async (
    one: Workspace,
    principal: Principal,
    run: {
      accepted: readonly string[]
      rehearse: boolean
      /** Story 671: the workflows skipped, which approve nothing. */
      skipped?: readonly string[]
      /** Story 787: the workflows that approved it, as they were then; as now by default. */
      approvedBy?: readonly StoredWorkflow[]
      still?: (tx: Db) => Promise<string | undefined>
      closing?: (tx: Db, change: { id: string; key: string }) => Promise<void>
      scheduledFor?: Date
      /** Story 788: no workflow covers it, so none is asked past, and its own rights decide. */
      uncovered?: boolean
      /** Story 700: an import nothing covers, published at once as its importer. */
      imported?: boolean
      /** Story 920: who is told why it is refused; null where more than one reads it. */
      told?: Principal | null
      /** What follows it at once, before its packages are installed. */
      made?: (outcome: PublishMade) => Promise<void>
      /** Story 1117: when what it puts up comes down again; as it has it otherwise. */
      until?: WorkspaceUntil | null | undefined
    },
  ): Promise<{
    refusals: string[]
    blockers: string[]
    outcome?: WorkspaceMergeOutcome
    changeId?: string
    merged?: number
    done?: number
    warnings?: string[]
  }> => {
    const merging = options.merge?.()
    if (!merging) return { refusals: [], blockers: ['Publishing is not available here.'] }
    if ((await new WorkspaceFileRepository(db).leftBehind(one.id)).length > 0)
      return { refusals: [], blockers: [LEFT_BEHIND.detail] }
    const refusals = run.uncovered
      ? await ownRefusals(merging, one, principal)
      : await approvedRefusals(merging, one, principal, run)
    if (refusals.length > 0) return { refusals, blockers: [] }
    // Story 681: the changes from other sites it holds are applied by it, as the merge route's.
    const staged = one.stagedChanges ?? []
    const appliedChanges = appliedWith(staged)
    const ending = endingAsks([one], principal)
    const outcome = await merging
      .run(one, principal, {
        seesAll,
        accepted: run.accepted,
        rehearse: run.rehearse,
        ...(await userIdOf(db, principal)),
        ...(appliedChanges.length > 0 ? { appliedChanges } : {}),
        changeKey: changeKeyOf(one),
        // Rehearsed as it will be made: on its approval (story 669).
        approved: !run.uncovered || asTimed(one),
        ...(run.still ? { still: run.still } : {}),
        closing: async (tx, change) => {
          await ending.run.closing(tx, change)
          await run.closing?.(tx, change)
        },
        ...(run.scheduledFor ? { scheduledFor: run.scheduledFor } : {}),
        ...(run.told === undefined ? {} : { told: run.told }),
        ...(run.until === undefined ? {} : { until: run.until }),
        made: async (made) => {
          await ending.mail()
          await run.made?.(made)
        },
      })
      .catch((error: unknown) => {
        if (!(error instanceof FileMergeRefused)) throw error
        return { ok: false as const, blockers: [error.message] }
      })
    if (!outcome.ok) return { refusals: [], blockers: outcome.blockers }
    if (outcome.rehearsed) await ending.mail()
    return {
      refusals: [],
      blockers: [],
      outcome,
      ...(outcome.changeId ? { changeId: outcome.changeId } : {}),
      merged: outcome.merged.length,
      done: outcome.done.length,
      ...(outcome.warnings ? { warnings: outcome.warnings } : {}),
    }
  }

  /** Story 1138: a workspace asked to be published by someone who may not. */
  const asking: PublishRequests = createPublishRequests({
    db,
    email: () => options.askerEmail?.(),
    seen: (one) => seenOf(mergingHere(), one),
    refusals: (one, principal, seen) =>
      ownRefusals(mergingHere(), one, principal, seen as Awaited<ReturnType<typeof seenOf>>),
    mayMerge: (one, principal) => mayMergeOpen(one, principal, mayApply),
    mayApply,
    covered: (one) => coveredByWorkflow(one),
    changedInMain: (one) => changedInMain(one),
  })

  /** The names of what Main changed since that is in the way of a workspace's merge. */
  const changedInMain = async (one: Workspace): Promise<string[]> => {
    const plan = await options.merge?.().preview(one)
    const files = await options.schema?.()?.plan(one.id)
    return [
      ...new Set([
        ...(plan?.conflicts ?? []).map((c) => c.name),
        ...(plan?.pending ?? []).flatMap((p) => (p.conflict ? [p.pending.name] : [])),
        ...(files?.conflicts ?? []).map((c) => c.path),
      ]),
    ]
  }

  const oneStep = <T>(
    step: OneStep,
    work: (workspace: Workspace) => Promise<T>,
    asked: { refused?: (value: T) => boolean; within?: Db } = {},
  ) =>
    inOneStep(
      {
        db: asked.within ?? db,
        snapshot: async (id, handle) => {
          await options.schema?.()?.snapshot(id, handle)
        },
        ...(options.onClosed ? { onClosed: options.onClosed } : {}),
      },
      step,
      work,
      asked.refused,
    )

  /** Story 1117: a time for what is published to come down again, and the change that does it. */
  const untils: WorkspaceUntilService = createWorkspaceUntil({
    db,
    preview: (one) => mergingHere().preview(one),
    refusals: async (one, principal, down) =>
      mergeRefusals(db, principal, down, one, {
        approved: approvedActs(await workspaceCoverage(db, one, down)),
      }),
    covered: async (one, down) => {
      const { workflows } = await workspaceCoverage(db, one, down)
      return workflows.some((w) => w.items.some((i) => i.does.includes('unpublish')))
        ? COVERED
        : undefined
    },
    senderOf: (key) => requests.senderOf(key),
    inOneStep: (step, work, within) => oneStep(step, work, { within }),
    takeDown: (tx, one, pages, by) => mergingHere().takeDown(tx, one, pages, by),
    audit: (by, one, detail) =>
      recordAudit(db, {
        category: 'content',
        action: 'Scheduled',
        source: 'job',
        userKey: by.id,
        userName: by.name,
        entityType: 'Workspace',
        entityKey: one.key,
        entityName: one.name,
        detail,
      }),
    tell: async (told) => options.tellGoLive?.(told),
    nudge: () => options.nudgeEvents?.(),
  })

  const requests: WorkspaceRequests = createWorkspaceRequests({
    db,
    published: () => untils.makeDue(),
    approvals: () => options.approvals?.(),
    ...(options.mayStage ? { mayStage: options.mayStage } : {}),
    ...(options.withoutApproval ? { withoutApproval: options.withoutApproval } : {}),
    ...(options.tell ? { tell: options.tell } : {}),
    ...(options.tellReady ? { tellReady: options.tellReady } : {}),
    ...(options.nudgeEvents ? { nudge: options.nudgeEvents } : {}),
    preview: async (one) => {
      const merging = options.merge?.()
      if (!merging) throw new Error('Publishing is not available here.')
      return merging.preview(one)
    },
    comments: () => options.comments?.(),
    losing: async (one, id) => options.merge?.().pagesOf?.(one, id),
    losses: async (one) => (await options.merge?.().losses?.(one)) ?? [],
    clashesAt: (one, at, principal) => goLive.inTheWayAt(one, at, principal),
    rehearse: (one, principal, accepted, skipped, approvedBy, told) =>
      checkedMerge(one, principal, {
        accepted,
        rehearse: true,
        ...(told === undefined ? {} : { told }),
        ...(skipped ? { skipped } : {}),
        ...(approvedBy ? { approvedBy } : {}),
      }),
    packagesRefused: async (one) => mergingHere().packages?.refused([one]),
    mayMerge: async (principal, one) =>
      mayMergeApproved(await acting(one, principal), principal, mayApply),
    mayTakeOff: (principal, one) => goLive.mayTakeOff(principal, one),
    scheduled: (id) => goLive.checkNow(id),
    refusals: async (one, principal, skipped, approvedBy) => {
      const merging = options.merge?.()
      return merging ? approvedRefusals(merging, one, principal, { skipped, approvedBy }) : []
    },
    changedInMain: (one) => changedInMain(one),
    places: async (one, keys) => {
      const found = await placesOf(
        one.id,
        keys.filter((k) => UUID.test(k)),
      )
      // Story 673: a file is in the tree its area lists it in.
      for (const key of keys.filter((k) => !UUID.test(k))) {
        const place = filePlace(key) || filePlace(`${WORKSPACE_SCHEMA_PREFIX}${key}`)
        if (place) found.set(key, [place])
      }
      return found
    },
    merge: async (one, sender, run) => {
      const fresh = {
        ...((await workspaces.byId(one.id)) ?? one),
        ...(one.asPublished ? { asPublished: true } : {}),
      }
      const { scheduled, ...asked } = run
      const done = await checkedMerge(fresh, sender, {
        ...asked,
        rehearse: false,
        ...(scheduled ? { scheduledFor: scheduled.at } : {}),
        made: async (made) => {
          if (!made.changeId) return
          options.onClosed?.(fresh.key)
          await audit(
            sender,
            'Publish',
            fresh,
            `Published "${fresh.name}" ${run.imported ? 'as it was imported' : `${run.withoutApproval ? 'without the approval of' : 'on approval through'} ${run.approvals}`}: ${made.merged.length} page(s), ${made.done.length} move(s) or delete(s)${scheduled ? `, ${scheduled.said()}` : ''}${namesSaid(made.warnings)}`,
            scheduled ? NOBODY_ASKING : { ipAddress: null, forwardedFor: null },
          )
        },
      })
      if (done.refusals.length > 0 || done.blockers.length > 0 || !done.changeId)
        return { ok: false, refusals: done.refusals, blockers: done.blockers }
      return {
        ok: true,
        changeId: done.changeId,
        ...(done.warnings ? { warnings: done.warnings } : {}),
        ...(done.outcome ? { outcome: done.outcome } : {}),
      }
    },
  })

  const mergingHere = (): WorkspaceMerging => {
    const merging = options.merge?.()
    if (!merging) throw new Error('Publishing is not available here.')
    return merging
  }

  /** What was accepted of a workspace, as a time keeps it: each draft and each loss as it is now. */
  const agreed = async (one: Workspace, accepted: readonly string[]) => {
    const merging = mergingHere()
    const named = draftsNamed(await merging.preview(one), accepted)
    return merging.losses ? agreedNow(await merging.losses(one), named) : named
  }

  /** Whether it is another site's change still as it came. An import's is asked as a workspace is. */
  const cameFromSite = async (one: Workspace): Promise<boolean> =>
    one.stagedAsCame && !(await stagedByImport(db, one.id))

  /** The workflows covering a workspace now. */
  const coveringNow = async (one: Workspace) => {
    if (await cameFromSite(one)) return []
    const workflows = await readWorkflows(db)
    if (workflows.length === 0) return []
    const coverage = await workspaceCoverage(db, one, await mergingHere().preview(one), workflows)
    return coverage.workflows.map((w) => w.workflow)
  }

  /** Story 788: a workspace scheduled, checked while it waits, and published at its time. */
  const goLive: WorkspaceGoLiveService = createWorkspaceGoLive({
    db,
    hiddenIn: (one, reader, keys) => hiddenIn(one, reader, keys),
    requests: {
      approvalOf: (one) => requests.approvalOf(one),
      senderOf: (key) => requests.senderOf(key),
      finishLeft: (before) => requests.finishLeft(before),
    },
    mayPublish: async (one, principal) =>
      mayMergeOpen(await acting(one, principal), principal, mayApply),
    refusals: (one, principal, approval) =>
      approval
        ? approvedRefusals(mergingHere(), one, principal, approval)
        : ownRefusals(mergingHere(), one, principal),
    rightsRefusals: (one, principal) => approvedRefusals(mergingHere(), one, principal, {}),
    covering: (one) => coveringNow(one),
    changedInMain,
    inItsWay: async (one, accepted) => {
      const merging = mergingHere()
      const files = await options.schema?.()?.plan(one.id)
      return [
        ...(lockedMerge([one]) ? [GO_LIVE_REASONS.locked] : []),
        ...(files?.problems ?? []),
        ...(files?.heldBack ?? []),
        ...(files?.refusals ?? []),
        ...(files?.inUse ?? []).map((one) => typeKept(one)),
        ...mergeBlockers(await merging.preview(one), accepted),
        ...lossesOf({ pages: [], pending: [], conflicts: [], findings: [] }, files?.items ?? [])
          .filter((loss) => !acceptedWith(loss, accepted))
          .map((loss) => loss.says),
        ...((await merging.waiting?.(one)) ?? []),
      ]
    },
    named: async (one, accepted) => agreed(one, accepted),
    // Story 789: only tried out here: what it is in the way of is looked at by its time.
    rehearse: (one, principal, accepted, approval, told) =>
      goingAhead(() =>
        checkedMerge(one, principal, {
          accepted,
          rehearse: true,
          ...(told === undefined ? {} : { told }),
          ...(approval
            ? { skipped: approval.skipped, approvedBy: approval.approvedBy }
            : { uncovered: true }),
        }),
      ),
    packages: {
      changed: async (those) => (await mergingHere().packages?.changed(those)) === true,
      refused: async (those) => mergingHere().packages?.refused(those),
    },
    rehearseAfter: async (before, those, principal, accepted, told) => {
      const outcome = await goingAhead(() =>
        mergingHere().run([...before, ...those.map((t) => t.workspace)], principal, {
          seesAll,
          accepted,
          rehearse: true,
          ...(told === undefined ? {} : { told }),
          approved: true,
          answers: new Map(those.map((t) => [t.workspace.id, t.answers])),
        }),
      )
      if (outcome.ok) return []
      return outcome.blockers.flatMap((b) =>
        those.flatMap(({ workspace }) => {
          const own = `In "${workspace.name}": `
          return b.startsWith(own) ? [b.slice(own.length)] : []
        }),
      )
    },
    releases: () => releases.timer,
    untils: () => untils.makeDue(),
    reopen: (principal, one) => requests.settled(principal, one),
    asked: {
      still: (tx, request) => asking.still(tx, request),
      end: (tx, one, by, how) => asking.end(tx, one, by, { state: 'scheduled', ...how }),
      mail: (told) => asking.mail(told),
    },
    merge: async (one, principal, { scheduled, ...run }) => {
      const done = await checkedMerge(one, principal, {
        ...run,
        told: null,
        rehearse: false,
        uncovered: true,
        scheduledFor: scheduled.at,
        made: async (made) => {
          options.onClosed?.(one.key)
          await audit(
            principal,
            'Publish',
            one,
            `Published "${one.name}": ${made.merged.length} page(s), ${made.done.length} move(s) or delete(s), ${scheduled.said()}${namesSaid(made.warnings)}`,
            NOBODY_ASKING,
          )
        },
      })
      if (done.refusals.length > 0 || done.blockers.length > 0)
        return { ok: false, refusals: done.refusals, blockers: done.blockers }
      return { ok: true }
    },
    settle: async (one) => {
      await mergingHere().settle?.(one)
      options.onClosed?.(one.key)
    },
    audit: async (by, action, one, detail) => {
      await recordAudit(db, {
        category: 'content',
        action,
        source: action === 'Not published' ? 'job' : 'request',
        userKey: by?.id ?? null,
        userName: by?.name ?? null,
        entityType: 'Workspace',
        entityKey: one.key,
        entityName: one.name,
        detail,
      })
    },
    tell: async (told) => options.tellGoLive?.(told),
    recover: async () => {
      try {
        await options.recoverPublishes?.()
      } finally {
        await options.merge?.().finish?.()
      }
    },
    nudge: () => options.nudgeEvents?.(),
  })

  /** Story 790: whether this person may change what a conflict is about, in a workspace. */
  const mayNotChange = async (
    one: Workspace,
    principal: Principal,
    { kind, key, field, name, mine, theirs }: SettledField,
  ): Promise<string | undefined> => {
    if (!mayUse(one, principal)) return 'Only its members change a workspace.'
    if (one.stagedAsCame || one.changeOnly) return takenWhole(one)
    if (options.locked?.() && !one.stagedChanges) return lockedSays(options.editedAt?.())
    if (kind === 'member') return `You may not change "${name}".`
    if (kind === 'file') {
      if (options.schema?.()?.codeLocked() && CODE_FILE_AREAS.has(areaOfFile(key)))
        return 'The site’s code is locked, so this file is not changed here.'
      return fileRefusals(principal, { [key]: true }, !!one.stagedChanges)[0]
    }
    const stands = (await standsIn(db, [normaliseUuid(key)], [undefined, one.id])).get(
      normaliseUuid(key),
    ) ?? [{ kind, chain: [], trashed: false }]
    const act: ChangeAct =
      field === '@access'
        ? 'access'
        : field === '@place'
          ? 'move'
          : field === '@deleted'
            ? 'delete'
            : 'update'
    if (!stands.every(({ chain }) => mayChangeAt(principal, kind, chain, [act])))
      return `You may not change the ${KIND_WORDS[kind]} "${name}".`
    const [alias = '', culture = '', segment = ''] = field.startsWith('@') ? [] : field.split('|')
    const language = field.startsWith('@name:') ? field.slice(6) : culture
    if (language && !hasCultureAccess(principal, [language]))
      return `"${name}" changes a language you do not work in.`
    const everyField = writesEveryProperty(principal)
    if (
      !alias ||
      (principal.hasAccessToAllLanguages && maySharedFields(principal.groups) && everyField)
    )
      return undefined
    const docs = new DocumentRepository(db, { nodeState: options.nodeState }).inWorkspace(one.id)
    const item = await docs.ofKind(kind).byKey(key)
    if (!item) return undefined
    const where = { alias, culture: culture || null, segment: segment || null }
    const [before, after] = [[{ ...where, value: mine }], [{ ...where, value: theirs }]]
    if (deniedSharedWrite(principal, { ...item, values: before }, after))
      return `You may not change "${alias}": every language shares it.`
    if (deniedBlockLanguage(principal, { ...item, values: before }, after))
      return `"${name}" changes a language you do not work in.`
    if (kind !== 'document' || everyField) return undefined
    const denied = deniedPropertyWrite(
      principal,
      await new ContentTypeRepository(db, { workspace: { id: one.id, key: one.key } })
        .resolveProperties(item.contentTypeKey)
        .catch(() => []),
      before,
      after,
    )
    return denied ? `You may not change "${denied.name}" (${denied.alias}).` : undefined
  }

  /** Story 902: why someone may not settle these of an item's fields in a workspace; none if they may. */
  const settleRefused = async (
    one: Workspace,
    principal: Principal,
    item: Pick<SettledField, 'kind' | 'key' | 'name'>,
    fields: ReadonlyArray<Pick<SettledField, 'field' | 'mine' | 'theirs'>>,
  ): Promise<Response | undefined> => {
    for (const each of fields.length > 0 ? fields : [{ field: '', mine: null, theirs: null }]) {
      const said = await mayNotChange(one, principal, { ...item, ...each })
      if (said) return json({ message: said, refusals: [said] }, 403)
    }
    return undefined
  }

  /** Story 902: why someone may not take a workspace, or what it holds, elsewhere; none if they may. */
  const notTakenBy = async (
    one: Workspace,
    principal: Principal,
  ): Promise<Response | undefined> => {
    const closed = await closedIn(db, principal, one, options.personal?.mayWrite)
    if (closed.length === 0) return undefined
    const { title, detail } = takeRefused(`"${one.name}"`, closed)
    return json({ message: saidOnce(title, detail), refusals: closed }, 403)
  }

  /** Story 893: those of these items whose values someone is not given in a workspace. */
  const hiddenIn = async (
    one: Workspace,
    reader: Principal,
    keys: readonly string[],
  ): Promise<ReadonlySet<string>> => {
    const reads = readsOf(db, reader, one.id)
    const out = new Set<string>()
    for (const key of new Set(keys)) if (UUID.test(key) && !(await reads.page(key))) out.add(key)
    return out.size > 0 && (await seesAll(reader, one)) ? new Set() : out
  }

  /** Story 790: the workspaces that go live together. */
  const releases: ReleasesService = createReleases({
    db,
    requests,
    goLive: () => goLive,
    repository: () => ({ nodeState: options.nodeState }),
    schema: () => options.schema?.(),
    mayPublish: async (one, principal) =>
      mayMergeOpen(await acting(one, principal), principal, mayApply),
    refusals: (one, principal, approval) =>
      approval
        ? approvedRefusals(mergingHere(), one, principal, approval)
        : ownRefusals(mergingHere(), one, principal),
    rightsRefusals: (one, principal) => approvedRefusals(mergingHere(), one, principal, {}),
    covering: (one) => coveringNow(one),
    mayNotChange,
    hiddenIn,
    agreed: (one, accepted) => agreed(one, accepted),
    heldBack: async (one) => {
      if ((await new WorkspaceFileRepository(db).leftBehind(one.id)).length > 0)
        return LEFT_BEHIND.detail
      return lockedMerge([one]) ? GO_LIVE_REASONS.locked : undefined
    },
    publish: async (chosen, principal, { goesAhead, release, ...run }) => {
      const staged = chosen.flatMap((one) => one.stagedChanges ?? [])
      const appliedChanges = appliedWith(staged)
      const publish = async () =>
        mergingHere().run(chosen, principal, {
          seesAll,
          ...run,
          release: { id: release.id, name: release.name },
          approved: true,
          ...(await userIdOf(db, principal)),
          ...(appliedChanges.length > 0 ? { appliedChanges } : {}),
          ...(chosen.length === 1 ? { changeKey: changeKeyOf(chosen[0] as Workspace) } : {}),
        })
      try {
        const outcome = await (goesAhead ? goingAhead(publish) : publish())
        return outcome.ok
          ? { refusals: [], blockers: [], outcome }
          : { refusals: [], blockers: outcome.blockers, inTurn: outcome.inTurn }
      } catch (error) {
        if (!(error instanceof FileMergeRefused)) throw error
        return { refusals: [], blockers: [error.message] }
      }
    },
    closed: (one) => options.onClosed?.(one.key),
    settle: async (one) => {
      await mergingHere().settle?.(one)
      options.onClosed?.(one.key)
    },
    audit: async (by, action, subject, detail, timer) => {
      await recordAudit(db, {
        category: 'content',
        action,
        source: timer ? 'job' : 'request',
        userKey: by?.id ?? null,
        userName: by?.name ?? null,
        entityType: subject.workspace ? 'Workspace' : 'Release',
        entityKey: subject.key,
        entityName: subject.name,
        detail,
      })
    },
    tell: async (told) => options.tellGoLive?.(told),
    nudge: () => options.nudgeEvents?.(),
  })

  /** Story 788: a time asked for: undefined for none, and a refusal for what is not a time. */
  const timeAsked = (asked: Record<string, unknown>): Date | Response | undefined => {
    if (asked.at === undefined || asked.at === null) return undefined
    const at = typeof asked.at === 'string' && asked.at.trim() ? new Date(asked.at) : undefined
    return at && !Number.isNaN(at.getTime())
      ? at
      : refused('Give the time as an ISO date and time.', 400)
  }

  /**
   * Story 1138: one asked to be published takes the times it was asked with, those still ahead,
   * where whoever publishes it gives none: as theirs, by their own rights.
   */
  const withTimesAsked = (one: Workspace, asked: Record<string, unknown>) => {
    if (!one.asks) return asked
    const ahead = (time: Date | null | undefined) =>
      time && time.getTime() > Date.now() ? time.toISOString() : null
    return {
      ...asked,
      at: asked.at === undefined ? ahead(one.asks.publishAt) : asked.at,
      until: asked.until === undefined ? ahead(one.until?.at) : asked.until,
    }
  }

  /** Story 1117: a time to unpublish asked for: null for none, undefined for as it has it. */
  const untilAsked = async (
    one: Workspace,
    principal: Principal,
    asked: Record<string, unknown>,
    at?: Date | null,
    /**
     * `past`: published past the workflows that cover it, which are not asked of this either;
     * `asking`: set by someone who may not publish it, for whoever does to give it as theirs.
     */
    how: { past?: boolean; asking?: boolean } = {},
  ): Promise<WorkspaceUntil | null | Response | undefined> => {
    const time = asked.until === null ? null : timeAsked({ at: asked.until })
    if (time instanceof Response) return time
    try {
      return await untils.asked(one, principal, time, { at, ...how })
    } catch (error) {
      return requestRefused(error)
    }
  }

  /** Story 789: `{ <conflict>: 'mine' | 'theirs' }`, or a refusal for what is not that. */
  const answersAsked = (
    given: unknown,
  ): Record<string, 'mine' | 'theirs'> | Response | undefined => {
    if (given === undefined || given === null) return undefined
    return typeof given === 'object' &&
      !Array.isArray(given) &&
      Object.values(given).every((take) => take === 'mine' || take === 'theirs')
      ? (given as Record<string, 'mine' | 'theirs'>)
      : refused('Settle each conflict with "mine" or "theirs".', 400)
  }

  /** Story 788: scheduled, or its time changed: answered as publishing it would be, and `scheduled`. */
  const scheduleOne = async (
    one: Workspace,
    principal: Principal,
    asked: Record<string, unknown>,
    at: Date,
    until?: WorkspaceUntil | null,
  ): Promise<Response> => {
    if (one.release) return refused(inReleaseWords(one.release), 409)
    if (one.sent && !one.approvedAt && !one.goLive && !one.asks) return refused(SENT_READ_ONLY, 409)
    if (!one.approvedAt && (await coveredByWorkflow(one))) return refused(COVERED, 409)
    if ((await new WorkspaceFileRepository(db).leftBehind(one.id)).length > 0)
      return json({ message: LEFT_BEHIND.title, refusals: [LEFT_BEHIND.detail] }, 409)
    const accept = Array.isArray(asked.accept)
      ? asked.accept.filter((a): a is string => typeof a === 'string')
      : []
    const answers = answersAsked(asked.answers)
    if (answers instanceof Response) return answers
    try {
      const { outcome, reopened } = await goLive.schedule(principal, one, {
        at,
        accept: mainWriter()?.goesAhead ? [...accept, ACCEPT_SCHEDULED] : accept,
        rehearse: asked.rehearse === true,
        ...(answers ? { answers } : {}),
        until,
        note: noteAsked(asked.note),
      })
      const now = asked.rehearse === true ? one : ((await workspaces.byId(one.id)) ?? one)
      const scheduled = (await scheduledViews([now], principal)).get(now.id)
      return json({
        ...(outcome?.ok ? publishedAs(outcome) : {}),
        rehearsed: asked.rehearse === true,
        at: at.toISOString(),
        // Story 789: settled, an approved one is sent for approval again.
        ...(reopened ? { reopened } : {}),
        ...(scheduled ? { goLive: scheduled } : {}),
      })
    } catch (error) {
      return requestRefused(error)
    }
  }

  /** Story 788: each scheduled workspace's time as it is answered, by its id. */
  const scheduledViews = async (
    list: readonly Workspace[],
    principal: Principal,
  ): Promise<Map<number, ScheduledView>> => {
    const waiting = list.filter((w) => w.goLive)
    const people = await peopleNamed(waiting.flatMap((w) => (w.goLive ? [w.goLive.by] : [])))
    const reasons = new Map<number, string | null>()
    const toSettle = new Set<number>()
    for (const w of waiting) {
      reasons.set(w.id, await goLive.reasonFor(w, principal))
      if (await goLive.unsettled(w)) toSettle.add(w.id)
    }
    return new Map(
      waiting.map((w) => {
        const time = w.goLive as WorkspaceGoLive
        return [
          w.id,
          {
            at: time.at.toISOString(),
            by: { key: time.by, name: people.get(time.by) ?? time.by },
            state:
              time.state === 'failed'
                ? 'not-published'
                : time.reason
                  ? 'cannot-publish'
                  : 'scheduled',
            reason: reasons.get(w.id) ?? null,
            ...(toSettle.has(w.id) ? { settle: true as const } : {}),
            mayUnschedule: mayUnschedule(w, principal),
          },
        ]
      }),
    )
  }

  const peopleNamed = async (keys: readonly string[]) =>
    new Map(
      (await new UserRepository(db).byKeys([...new Set(keys)])).map((u) => [
        normaliseUuid(u.key),
        u.name,
      ]),
    )

  /** Story 787: one approved and waiting merged by hand, written as its sender. */
  const mergeApproved = async (
    one: Workspace,
    principal: Principal,
    asked: Record<string, unknown>,
    until?: WorkspaceUntil | null,
  ): Promise<Response> => {
    try {
      const going = Array.isArray(asked.accept) && asked.accept.includes(ACCEPT_SCHEDULED)
      const merge = () =>
        requests.mergeHeld(principal, one, { rehearse: asked.rehearse === true, until })
      const outcome = await (going ? goingAhead(merge) : merge())
      if (asked.rehearse !== true) afterWrite(() => void goLive.recheckOthers())
      return json(outcome?.ok ? publishedAs(outcome) : outcome)
    } catch (error) {
      return requestRefused(error)
    }
  }

  /**
   * Story 667: whoever decides its waiting request looks round it; story 675: its approvers
   * too while it is sent back, to take part in its comments. Never a write.
   */
  const decidesOn = async (principal: Principal, workspace: Workspace): Promise<boolean> =>
    (workspace.sent === true && (await requests.approves(principal, workspace))) ||
    (await approverIn(db, workspace, principal)) ||
    // Story 693: an administrator opens one in progress from its workflow's page.
    (principal.isAdmin && !principal.ci && (await inAWorkflow(db, workspace)))

  /** They, and (story 1138) someone asked to publish it, who opens in it what they may in Main. */
  const looksRound = async (principal: Principal, workspace: Workspace): Promise<boolean> =>
    asking.isTold(principal, workspace) || (await decidesOn(principal, workspace))

  /** Whether someone sees all a workspace holds: an administrator, and who decides its request. */
  const seesAll = async (principal: Principal, workspace: Workspace): Promise<boolean> =>
    principal.isAdmin || (await decidesOn(principal, workspace))

  /** Story 893: an answer to someone working in these workspaces, by what they may open there. */
  const toMember = async <T>(
    principal: Principal,
    chosen: readonly Workspace[],
    value: T,
  ): Promise<T> => {
    let out = value
    for (const one of chosen) {
      const named = (await readsOf(db, principal, one.id).named(out)) as T
      if (named !== out && !(await seesAll(principal, one))) out = named
    }
    return out
  }

  /** Story 893: a refusal of one changed item's values to someone who may not open it there. */
  const valuesRefused = async (
    principal: Principal,
    workspace: Workspace,
    item: { page: string; name: string },
  ): Promise<Response | undefined> =>
    (await readsOf(db, principal, workspace.id).page(item.page)) ||
    (await seesAll(principal, workspace))
      ? undefined
      : refused(`You may not see "${item.name}".`, 403)

  /** Story 664: a refusal of a workspace's request, with what stands in the way. */
  const requestRefused = (thrown: unknown): Response => {
    const error = asRequestRefused(thrown)
    if (!(error instanceof ApprovalRefused)) throw error
    return json(
      {
        message: error.message,
        ...(error instanceof ApprovalRefused && 'toAccept' in error
          ? {
              toAccept: error.toAccept,
              asksSender: (error as { asksSender?: boolean }).asksSender === true,
              ...('stillToAccept' in error ? { stillToAccept: error.stillToAccept } : {}),
            }
          : {}),
        ...(error instanceof RequestRefused && error.items.length > 0
          ? { blockers: error.items }
          : {}),
        // Story 789: each conflict with one scheduled before it, to be settled.
        ...(error instanceof ConflictsWithScheduled ? { conflicts: error.conflicts } : {}),
        // Story 668: who it would go to, where that was known before it was refused.
        ...(error instanceof ApprovalRefused && 'workflows' in error
          ? { workflows: error.workflows }
          : {}),
      },
      error.status,
    )
  }

  /**
   * Story 664: whether a workflow covers what this workspace would merge, so it goes to Main
   * only by being sent for approval. A change staged from another site and applied whole is not
   * asked: it is applied as it came. Story 672 lets an administrator past this.
   */
  const coveredByWorkflow = async (
    one: Workspace,
    stored?: readonly StoredWorkflow[],
    plan?: MergePlan,
  ): Promise<boolean> => {
    if (one.state !== 'open' || (await cameFromSite(one))) return false
    const merging = options.merge?.()
    if (!merging) return false
    const workflows = stored ?? (await readWorkflows(db))
    if (workflows.length === 0) return false
    const coverage = await workspaceCoverage(
      db,
      one,
      plan ?? (await merging.preview(one)),
      workflows,
    )
    return coverage.workflows.length > 0
  }

  /** Story 856: someone who may make no release puts a workspace only in one there is. */
  const releasable = async (principal: Principal): Promise<boolean> =>
    mayManageReleases(principal) || (await new WorkspaceReleaseRepository(db).anyOpen())

  /** When what a published one put up comes down, as the change that does it stands now. */
  const untilStands = async (key: string): Promise<{ until?: string }> => {
    const goLive = (await workspaces.byKey(key))?.goLive
    return goLive ? { until: goLive.at.toISOString() } : {}
  }

  /** A workspace as its routes answer it, with what it has in conflict (story 407). */
  const viewed = async (workspace: Workspace, principal: Principal) => ({
    ...viewOf(
      workspace,
      principal,
      (await workspaces.conflictCounts([workspace.id])).get(workspace.id) ?? 0,
      mayApply,
      mayMerge(workspace, principal, mayApply) && (await coveredByWorkflow(workspace)),
      await releasable(principal),
    ),
    ...linkedTo(workspace, await linkedNames()),
    ...changeSaid((await changesOfWorkspaces(db, [workspace])).get(workspace.id)),
    ...(workspace.goLive
      ? { goLive: (await scheduledViews([workspace], principal)).get(workspace.id) }
      : {}),
    ...(workspace.asks && (mayUse(workspace, principal) || workspace.askedOf || principal.isAdmin)
      ? { asks: await asking.view(principal, workspace) }
      : {}),
    mayAsk: await mayAsk(principal, workspace),
    ...(workspace.takesDown ? { passedOver: await untils.passedOver(workspace) } : {}),
    ...(workspace.untilMade ? await untilStands(workspace.untilMade) : {}),
    ...(workspace.wentLive
      ? {
          wentLive: {
            at: workspace.wentLive.at.toISOString(),
            by: {
              key: workspace.wentLive.by,
              name:
                (await peopleNamed([workspace.wentLive.by])).get(workspace.wentLive.by) ??
                workspace.wentLive.by,
            },
          },
        }
      : {}),
  })

  const mayAsk = async (principal: Principal, one: Workspace): Promise<boolean> =>
    options.merge?.() !== undefined &&
    (await new WorkspaceFileRepository(db).leftBehind(one.id)).length === 0 &&
    (await asking.mayAsk(principal, one))

  const changeSaid = (change: WorkspaceChangeSaid | undefined) => (change ? { change } : {})

  const linkedNames = () => new LinkedWorkspaceRepository(db).openLinks()
  const linkedTo = (workspace: Workspace, links: Awaited<ReturnType<typeof linkedNames>>) => {
    const link = links.get(workspace.key)
    return link ? { linked: { site: link.site.name, name: link.name } } : {}
  }

  /** A page Main rendered that failed, kept with its errors under the key `shared`. */
  const noteShared = async (pages: readonly Pick<PageResult, 'ok' | 'url' | 'error'>[]) => {
    const checks = options.checks?.()
    for (const page of pages)
      if (!page.ok && page.url)
        await checks?.note(
          { key: MAIN_WORKSPACE_KEY },
          page.url,
          page.error ?? 'It did not render.',
        )
  }

  /**
   * Story 447: Main, under the key `shared`: read as the site serves it, looked at by
   * `open` and links, and refused, with why, whatever only a workspace does.
   */
  async function sharedRoute(
    request: Request,
    principal: Principal,
    sub: string | undefined,
    member: string | undefined,
    body: () => Promise<Record<string, unknown>>,
    client: Client,
  ): Promise<Response> {
    const shared = options.shared?.()
    const method = request.method
    const query = new URL(request.url).searchParams
    const no = (why: keyof typeof SHARED_REFUSALS | string) =>
      refused(SHARED_REFUSALS[why] ?? 'There is nothing here.', SHARED_REFUSALS[why] ? 400 : 404)
    if (!sub) {
      if (method === 'GET') return json(MAIN_VIEW)
      if (method === 'PATCH') return no('rename')
      if (method === 'DELETE') return no('discard')
      return new Response(null, { status: 405 })
    }
    if (sub in SHARED_REFUSALS && sub !== 'rename' && sub !== 'discard') return no(sub)
    if (!shared) return refused('There is nothing here.', 404)
    if (sub === 'changes' && !member && method === 'GET') return json({ items: [] })
    if (sub === 'changes' && member === 'copy') return refused(COPY_MAIN, 400)
    // Story 679: Main is what an item is brought up to.
    if (sub === 'changes' && member === 'update') return no('update')
    if (sub === 'diff' && !member && method === 'GET')
      // Main is its own base, and what a merge into it would change is nothing.
      return json({
        against: query.get('against') === 'base' ? 'base' : 'main',
        pages: [],
        pending: [],
        files: [],
      })
    if (sub === 'render' && !member && method === 'GET') {
      const path = query.get('path') ?? '/'
      // Story 662: Main's pages are read by what the person may read, as a workspace's are.
      const rendered = await shared.render(path, readsOf(db, principal).page)
      if (rendered.status === 'hidden') return refused('There is no such page.', 404)
      const verdict = pageVerdict(rendered)
      if (!verdict.ok) await noteShared([{ ok: false, url: path, error: verdict.says }])
      return json(rendered)
    }
    if ((sub === 'pages' && method === 'GET') || (sub === 'check' && method === 'POST')) {
      if (member) return refused('There is nothing here.', 404)
      const asked = sub === 'check' ? await body() : {}
      const since =
        (typeof asked.since === 'string' ? asked.since : query.get('since')) || undefined
      const all = asked.all === true || query.get('all') === 'true'
      const checked = await shared.check(since, all)
      if (!checked) return refused('There is no such change.', 404)
      await noteShared(checked.pages)
      if (sub === 'check') return json(checked)
      return json({
        items: query.get('failing') === 'true' ? checked.pages.filter((p) => !p.ok) : checked.pages,
      })
    }
    if (sub === 'errors' && !member && method === 'GET') {
      const checks = options.checks?.()
      const since = query.get('since') ? new Date(query.get('since') as string) : undefined
      const items = checks
        ? await checks.errors(
            { key: MAIN_WORKSPACE_KEY },
            since && !Number.isNaN(since.getTime()) ? since : undefined,
          )
        : []
      return json({ items })
    }
    if (sub === 'open' && !member && method === 'POST') {
      const asked = await body()
      const path = asked.path === undefined || asked.path === null ? '/' : asked.path
      if (!isSitePath(path)) return refused('Give a path on the site, such as /about.', 400)
      const url = await shared.open(principal, path, request)
      return url ? json({ url }) : refused('You may not open it.', 403)
    }
    if (sub === 'links') {
      const links = shared.links
      const viewed = (l: SharedLinkView) => ({
        id: l.id,
        madeBy: l.madeBy,
        writes: l.writes,
        createdAt: l.createdAt.toISOString(),
        expiresAt: l.expiresAt.toISOString(),
        withdrawn: l.withdrawnAt !== null,
      })
      // An administrator sees and withdraws every link to Main; anyone else, their own.
      if (!member && method === 'GET')
        return json({
          items: (await links.list(principal.isAdmin ? undefined : principal.id)).map(viewed),
        })
      if (!member && method === 'POST') {
        const most = options.links?.().maxDays() ?? 0
        if (most <= 0) return refused('This site makes no links: CROMBOLO_LINK_MAX_DAYS is 0.', 403)
        const asked = await body()
        const days = typeof asked.days === 'number' ? asked.days : most
        if (!(days > 0) || days > most)
          return refused(`A link lasts at most ${most} day(s) here.`, 400)
        if (asked.writes !== undefined && typeof asked.writes !== 'boolean')
          return refused('Say whether it lets its holder write as true or false.', 400)
        const writes = asked.writes === true
        if (writes && !principal.isAdmin)
          return refused(
            'Only an administrator makes a link that lets its holder do more than look.',
            403,
          )
        const made = await links.make(principal, days, writes, request)
        await audit(
          principal,
          'Link',
          MAIN_VIEW,
          `A link to Main for ${days} day(s)${writes ? ', letting its holder write' : ', to look'}`,
          client,
        )
        return json(made, 201)
      }
      if (member && method === 'DELETE') {
        const link = await links.byId(Number(member))
        const mine = link && (principal.isAdmin || link.madeBy === normaliseUuid(principal.id))
        if (!link || !mine || !(await links.withdraw(link.id)))
          return refused('There is no such link.', 404)
        await audit(principal, 'Unlink', MAIN_VIEW, 'Withdrew a link to Main', client)
        return new Response(null, { status: 204 })
      }
    }
    return refused('There is nothing here.', 404)
  }

  interface Call {
    request: Request
    principal: Principal
    client: Client
    /** Workspaces off, or not for this person: what every route but `mine` answers. */
    refusal: Response | undefined
    /** The path's segments, decoded: `[key, sub, member]` and anything after. */
    parts: () => string[]
    /** The workspace the path names, as this person may use it, or why not. */
    workspace: () => Promise<Opened | Response>
    body: () => Promise<Record<string, unknown>>
  }

  interface Opened {
    found: Workspace
    usable: boolean
    adminRead: boolean
    heldToAccess: boolean
    owner: boolean
    mayRead: ReturnType<typeof readsOf>
    answer: (value: unknown, status?: number) => Promise<Response>
  }

  /** The workspace `parts` names, with what `principal` may do with it; a refusal otherwise. */
  const workspaceOf = async (
    request: Request,
    principal: Principal,
    parts: string[],
  ): Promise<Opened | Response> => {
    const [key, sub, member] = parts as [string, string | undefined, string | undefined]
    const named = UUID.test(key) ? await workspaces.asked(key) : undefined
    const found = named && (await acting(named, principal))
    // An administrator may list and discard any, to clear one left behind, and read one
    // only when they ask to (story 401).
    const usable = found && mayUse(found, principal)
    const discardable = found && (usable || principal.isAdmin)
    const aRead =
      (request.method === 'GET' &&
        (sub === undefined || WORKSPACE_READS.has(sub)) &&
        (sub !== 'changes' || !member)) ||
      (request.method === 'POST' && !member && sub !== undefined && POSTED_READS.has(sub)) ||
      // Story 734: clearing changes only the person's own temporary records.
      (request.method === 'DELETE' && sub === 'records' && !member)
    // An administrator reads any, whoever it is shared with, and merges any (story 650).
    // Story 672: and merges one without approval, whoever it is shared with.
    const adminMerge =
      request.method === 'POST' &&
      (sub === 'publish' ||
        sub === 'without-approval' ||
        sub === 'unschedule' ||
        sub === 'decline') &&
      !member &&
      principal.isAdmin
    // Story 1138: someone asked to publish it does, or sends it back.
    const askedOf =
      request.method === 'POST' &&
      !member &&
      (sub === 'publish' || sub === 'decline' || (sub === 'unschedule' && !found?.asks))
    const adminRead = !usable && principal.isAdmin && (aRead || adminMerge)
    // Story 666: whoever decides its waiting request looks round it and compares its changes.
    const approverRead =
      found !== undefined &&
      !usable &&
      !adminRead &&
      ((askedOf && found.askedOf !== undefined) ||
        ((aRead || (request.method === 'GET' && sub === 'changes' && member === 'diff')) &&
          (await looksRound(principal, found))))
    // Story 384: one its owner shows to every editor is read by them, and changed by its
    // members; story 416: every read, by someone with the Content section.
    const readable = found?.visibility === 'editors' && hasSection(principal, 'site') && aRead
    // Story 416: an editor not in it sees only the pages and files they may in Main.
    const heldToAccess = !usable && !adminRead && !approverRead && readable
    const mayRead = readsOf(db, principal, found?.id, { inMain: true })
    const answer = async (value: unknown, status = 200) =>
      json(
        heldToAccess
          ? await mayRead.hold(value)
          : usable || approverRead
            ? await toMember(principal, [found], value)
            : value,
        status,
      )
    if (
      !found ||
      (!usable &&
        !readable &&
        !adminRead &&
        !approverRead &&
        !(discardable && request.method === 'DELETE' && !sub))
    )
      return refused('There is no such workspace.', 404)
    return {
      found,
      usable: Boolean(usable),
      adminRead: adminRead || approverRead,
      heldToAccess,
      // Story 1148: whoever may do all a change does settles it as its owner.
      owner:
        found.ownerKey === normaliseUuid(principal.id) ||
        found.actsFor === normaliseUuid(principal.id),
      mayRead,
      answer,
    }
  }

  type Handle = (call: Call, params: Params) => Response | undefined | Promise<Response | undefined>

  /** Every route but `mine` answers only where workspaces are on, for those they are for. */
  const guarded =
    (handle: Handle): Handle =>
    (call, params) =>
      call.refusal ?? handle(call, params)

  /** A route on one workspace: answered only once the path names one this person may use. */
  const inOne = (
    handle: (
      call: Call,
      w: Opened,
      sub: string | undefined,
      member: string | undefined,
    ) => ReturnType<Handle>,
  ): Handle =>
    guarded(async (call) => {
      const w = await call.workspace()
      if (w instanceof Response) return w
      const [, sub, member] = call.parts()
      if (
        w.found.sent &&
        sentRefuses(
          call.request.method,
          sub,
          member,
          w.found.approvedAt !== undefined ||
            w.found.goLive !== undefined ||
            w.found.asks !== undefined,
        )
      )
        return refused(
          answersConflict(sub, member)
            ? await whyNotResolved(w.found, call.principal)
            : sentReadOnly(w.found),
          409,
        )
      const answer = await handle(call, w, sub, member)
      // Published meanwhile, it holds nothing more, and what it lacks is not the reason.
      const refusal = answer && answer.status >= 400 && answer.status < 500
      return refusal &&
        writes(call.request.method) &&
        w.found.state === 'open' &&
        (await workspaces.byId(w.found.id))?.state === 'merged'
        ? refused(PUBLISHED_ALREADY, 409)
        : answer
    })

  /** Whether it is a conflict answered, of an item or a file. */
  const answersConflict = (sub: string | undefined, member: string | undefined) =>
    (sub === 'conflicts' && !member) || (sub === 'files' && member === 'resolve')

  const whyNotResolved = async (found: Workspace, principal: Principal): Promise<string> =>
    found.release
      ? (notEditable(found) as string)
      : resolvedAfter(
          found,
          found.goLive
            ? mayUnschedule(found, principal)
            : (await requests.ofWorkspace(principal, found)).request?.can.withdraw === true,
        )

  /**
   * Stories 1149 and 1333: a change with no workspace as its conflicts are answered while it is
   * only that: one from another site by whoever may apply it, any other by whoever it is for.
   * Anything else read only is refused.
   */
  const settling = (found: Workspace, principal: Principal, request: Request) => {
    if (!found.stagedReadOnly || request.method !== 'POST') return found
    if (!found.stagedAsCame && !found.changeOnly) return refused(takenWhole(found), 409)
    const busy = notEditable(found)
    if (busy) return refused(busy, 409)
    if (found.stagedAsCame ? !mayApply(principal) : !mayUse(found, principal))
      return refused(
        found.stagedAsCame ? APPLY_REFUSED : 'Only its members change a workspace.',
        403,
      )
    return { ...found, stagedAsCame: false, changeOnly: false }
  }

  /**
   * Story 677: one item the workspace changed put back as Main has it, by someone who may
   * change it there; a page or file made there goes. Recorded in the audit log under the
   * workspace, as its history.
   */
  const undoChange = async (
    { found, usable }: Opened,
    principal: Principal,
    item: { page: string } | { path: string },
    client: Client,
  ): Promise<Response> => {
    if (!usable) return refused('Only its members change a workspace.', 403)
    if (found.state === 'merged') return refused('This workspace was published already.', 409)
    if (found.stagedReadOnly) return refused(takenWhole(found), 409)
    const undone =
      'page' in item
        ? await undoPage(found, principal, item.page)
        : await undoFile(found, principal, item.path)
    if (undone instanceof Response) return undone
    await options.comments?.()?.settle(principal, found)
    await audit(principal, 'Undo', found, `Undid the changes to "${undone.name}"`, client)
    return json({ undone })
  }

  /** Why a page's name finds nothing it changed; a key of nothing is as one it has not changed (story 989). */
  const notChanged = (page: string, found: Extract<NodeRefResolution, { ok: false }>) =>
    refused(
      UUID.test(page)
        ? 'The workspace has not changed that page.'
        : describeRefFailure(page, found),
      404,
    )

  /** Story 1021: refused where the item would go with what the workspace deletes, or into itself. */
  const staysMoved = async (workspace: number, node: { id: number; path: string }) => {
    const why = cannotUndo(await placesIn(db, workspace), node)
    if (!why) return undefined
    const { text } = (await new NodeRepository(db).byId(node.id)) ?? {}
    return refused(
      why === 'deleted'
        ? `What "${text}" was in is deleted in this workspace. Undo that first.`
        : `What "${text}" was in is inside it in this workspace. Undo that first.`,
      409,
    )
  }

  const undoPage = async (
    found: Workspace,
    principal: Principal,
    ref: string,
    /** Story 1042: it stays where this is no longer how it stands. */
    asItStood?: string,
  ): Promise<Response | { page: string; name: string }> => {
    const changes = await workspaces.changes(found.id)
    // A page Main deleted since is named by its node (`gone:<id>`), and only waits there.
    const gone = /^gone:(\d+)$/.exec(ref)
    if (gone) {
      const change = changes.find((c) => c.key === ref)
      if (!change) return refused('The workspace has not changed that page.', 404)
      await workspaces.dropPending(found.id, Number(gone[1]))
      return { page: ref, name: change.name }
    }
    // Paths name pages; a key names a page, a media item or a Library item.
    const resolved = await resolveNamed(db, principal, [ObjectTypes.Document], ref, found.id)
    if (!resolved.ok) return notChanged(ref, resolved)
    const node = resolved.node
    const kind = node.objectType ? KIND_OF[node.objectType] : undefined
    const key = normaliseUuid(node.key)
    const listed = changes.filter((c) => c.key === key)
    if (!kind || listed.length === 0)
      return refused('The workspace has not changed that page.', 404)
    const name = listed[0]?.name || key
    const chain = (await chainsOf(db, [Number(node.id)])).get(Number(node.id)) ?? []
    if (!mayChangeAt(principal, kind, chain, ['update']))
      return refused(`You may not change the ${KIND_WORDS[kind]} "${name}".`, 403)
    const made = node.workspaceId === found.id
    const stays = made ? undefined : await staysMoved(found.id, node)
    if (stays) return stays
    try {
      await new DocumentRepository(db, { nodeState: options.nodeState })
        .ofKind(kind)
        .inWorkspace(found.id)
        .atomically(async (pages, tx) => {
          await assertNodeMayWrite(tx, options.nodeState ?? BASELINE_NODE_STATE)
          if (
            asItStood !== undefined &&
            (await copier.pageStands(found, { page: key, kind, name }, tx, pages)) !== asItStood
          )
            throw new ChangedMeanwhile(name)
          const held = new WorkspaceRepository(tx)
          if (made) await pages.delete(key)
          else {
            await held.dropPage(found.id, Number(node.id))
            await held.takeOut(found.id, Number(node.id))
            // What was made in what Main has in the bin does not go there with it (story 1021).
            await keepFromBin(tx, { id: Number(node.id) })
          }
          await held.settled(found.id, { key })
        })
    } catch (error) {
      if (error instanceof WorkspaceRefusedError || error instanceof ChangedMeanwhile)
        return refused(error.message, 409)
      throw error
    }
    return { page: key, name }
  }

  /** Story 971: a move, sort or deletion waiting in it dropped, by someone who may undo it on its page. */
  const dropPart = async (
    found: Workspace,
    principal: Principal,
    nodeId: number,
  ): Promise<Response | { name: string }> => {
    if (found.stagedReadOnly) return refused(takenWhole(found), 409)
    const waiting = (await workspaces.pending(found.id)).find((p) => p.nodeId === nodeId)
    if (!waiting) return refused('There is nothing here.', 404)
    const node = waiting.key
      ? await new NodeRepository(db, { workspace: found.id }).byKey(waiting.key)
      : undefined
    const kind = node?.objectType ? KIND_OF[node.objectType] : undefined
    const name = waiting.name || node?.text || (waiting.key ?? 'a page')
    if (kind) {
      const chain = (await chainsOf(db, [nodeId])).get(nodeId) ?? []
      if (!mayChangeAt(principal, kind, chain, ['update']))
        return refused(`You may not change the ${KIND_WORDS[kind]} "${name}".`, 403)
    }
    const there = await new NodeRepository(db).byId(nodeId)
    const stays = there && (await staysMoved(found.id, there))
    if (stays) return stays
    await db.transaction(async (tx) => {
      await assertNodeMayWrite(tx, options.nodeState ?? BASELINE_NODE_STATE)
      await new WorkspaceRepository(tx).takeOut(found.id, nodeId)
      await keepFromBin(tx, { id: nodeId })
    })
    return { name }
  }

  /** Why it cannot be discarded for the types it made, as this person may be told; undefined where it can. */
  const usedElsewhere = async (found: Workspace, person: Principal) => {
    const uses = await workspaces.typesUsedElsewhere(found.id)
    if (uses.length === 0) return undefined
    const theirs = await openable(db, person, uses)
    return usedElsewhereWords(found, theirs, uses.length - theirs.length)
  }

  const undoFile = async (
    found: Workspace,
    principal: Principal,
    path: string,
    /** Story 1042: as for a page. */
    asItStood?: string,
  ): Promise<Response | { path: string; name: string }> => {
    const schema = options.schema?.()
    if (!schema) return refused('There is no such file here.', 404)
    const key = schema.keyFor(path)
    if (!isPlainKey(key)) return refused('That file is not in one place.', 400)
    const change = (await new WorkspaceFileRepository(db).changes(found.id, key)).find(
      (c) => c.path === key,
    )
    if (!change && !(await new WorkspaceFileRepository(db).isLost(found.id, key)))
      return refused('The workspace has not changed that file.', 404)
    const own = fileRefusals(principal, { [key]: true }, !!found.stagedChanges)
    if (own.length > 0) return json({ message: own[0], refusals: own }, 403)
    if (schema.codeLocked() && CODE_FILE_AREAS.has(areaOfFile(key)))
      return refused('The site’s code is locked, so this file is not changed here.', 409)
    try {
      const back = await schema.putBack(
        { id: found.id, key: found.key },
        path,
        asItStood === undefined
          ? undefined
          : async (tx) => (await copier.fileStands(found, key, tx)) !== asItStood,
      )
      if (!back && asItStood !== undefined)
        return refused(
          new ChangedMeanwhile(fileName(change ? keptText(change) : null, key)).message,
          409,
        )
    } catch (error) {
      if (!(error instanceof DefinitionsRefused)) throw error
      if (error.inUse)
        return refused(
          `${error.inUse.name} is used by ${await namesTold(db, principal, error.inUse.items, found.id)}, so its changes can't be undone.`,
          409,
        )
      return json(
        {
          message: `The changes to ${schema.shown(key)} can't be undone: ${error.problems.map((p) => p.message).join('; ')}`,
          refusals: error.problems.map((p) => p.message),
        },
        409,
      )
    }
    const still = (await schema.plan(found.id)).conflicts.map((c) => c.path)
    await workspaces.settled(found.id, { files: { keep: still } })
    return { path: schema.shown(key), name: fileName(change ? keptText(change) : null, key) }
  }

  const copier = createWorkspaceCopy(
    db,
    () => new DocumentRepository(db, { nodeState: options.nodeState }),
    async (workspace, files) => {
      if (files.length === 0) return
      const schema = options.schema?.()
      if (!schema) throw new CopyRefused('There is no such file here.')
      await schema.copyIn(
        { id: workspace.id, key: workspace.key },
        files.map((f) => ({ key: f.path, text: f.text, class: f.class })),
      )
    },
  )

  /** Story 678: the item a copy names, as the first workspace changed it, or why not. */
  const copiedItem = async (
    found: Workspace,
    principal: Principal,
    asked: Record<string, unknown>,
  ): Promise<Response | Copied> => {
    const page = typeof asked.page === 'string' ? asked.page.trim() : ''
    const path = typeof asked.path === 'string' ? asked.path.trim() : ''
    if (page) {
      const resolved = await resolveNamed(db, principal, [ObjectTypes.Document], page, found.id)
      if (!resolved.ok) return notChanged(page, resolved)
      const node = resolved.node
      const kind = node.objectType ? KIND_OF[node.objectType] : undefined
      const key = normaliseUuid(node.key)
      const listed = (await workspaces.changes(found.id)).filter((c) => c.key === key)
      if (!kind || listed.length === 0)
        return refused('The workspace has not changed that page.', 404)
      const name = listed[0]?.name || key
      if (listed.every((c) => !COPIED_KINDS.has(c.kind)))
        return refused("That change can't be copied.", 409)
      const chain = (await chainsOf(db, [Number(node.id)])).get(Number(node.id)) ?? []
      if (!mayChangeAt(principal, kind, chain, ['update']))
        return refused(`You may not change the ${KIND_WORDS[kind]} "${name}".`, 403)
      return { page: key, kind, name }
    }
    if (!path) return refused('Name the page or the file to copy.', 400)
    const schema = options.schema?.()
    if (!schema) return refused('There is no such file here.', 404)
    const key = schema.keyFor(path)
    if (!isPlainKey(key)) return refused('That file is not in one place.', 400)
    const change = (await new WorkspaceFileRepository(db).changes(found.id, key)).find(
      (c) => c.path === key,
    )
    if (!change) return refused('The workspace has not changed that file.', 404)
    return { path: key, name: fileName(keptText(change), key) }
  }

  /** Story 991: why someone may not copy a page into a workspace: what a save of it there asks. */
  const copyRefusal = async (
    principal: Principal,
    from: Workspace,
    to: Workspace,
    { page, kind, name }: CopiedPage,
  ): Promise<string | undefined> => {
    const barred = `You may not change the ${KIND_WORDS[kind]} "${name}".`
    const { acts, cultures, into, before, after } = await copier.changing(from, to, {
      page,
      kind,
      name,
    })
    const may = async (key: string | null, asked: readonly ChangeAct[]) => {
      if (key === null) return mayChangeAt(principal, kind, [], asked)
      const stands =
        (await standsIn(db, [key], [undefined, to.id])).get(key) ??
        (await standsIn(db, [key], [from.id])).get(key)
      return (stands ?? [{ chain: [], trashed: false }]).every(({ chain, trashed }) =>
        mayChangeAt(principal, kind, chain, asked, trashed),
      )
    }
    const there = (await standsIn(db, [page], [undefined, to.id])).has(page)
    if (
      there
        ? !(await may(page, ['update', ...acts]))
        : !(await may(after?.parentKey ?? null, ['create']))
    )
      return barred
    if (into !== undefined && !(await may(into, ['into']))) return barred

    const inLanguage = (item: typeof after, culture: string) => ({
      name: item?.variants.find((v) => v.culture === culture)?.name ?? null,
      values: new Map(
        environmentsApart(item?.values ?? [])
          .filter((v) => v.culture === culture && v.value !== null && v.value !== undefined)
          .map((v) => [`${v.alias.toLowerCase()}|${v.segment ?? ''}`, v.value]),
      ),
    })
    const written = after
      ? [...(before ? [before] : []), after].flatMap((item) =>
          [...item.values, ...item.variants].flatMap((v) => v.culture || []),
        )
      : []
    const changed = [...new Set(written)].filter((culture) => {
      const [was, is] = [inLanguage(before, culture), inLanguage(after, culture)]
      return (
        was.name !== is.name ||
        was.values.size !== is.values.size ||
        [...is.values].some(([where, value]) => !sameValue(was.values.get(where), value))
      )
    })
    if (!hasCultureAccess(principal, [...changed, ...cultures]))
      return `"${name}" changes a language you do not work in.`
    if (!after) return undefined
    const [old, next] = [environmentsApart(before?.values ?? []), environmentsApart(after.values)]
    if (before) {
      const shared = deniedSharedWrite(principal, { ...before, values: old }, next)
      if (shared) return `You may not change "${shared}": every language shares it.`
      if (deniedBlockLanguage(principal, { ...before, values: old }, next))
        return `"${name}" changes a language you do not work in.`
    }
    if (kind !== 'document' || writesEveryProperty(principal)) return undefined
    const denied = deniedPropertyWrites(
      principal,
      await new ContentTypeRepository(db, {
        workspace: { id: from.id, key: from.key },
      }).resolveProperties(after.contentTypeKey),
      old,
      next,
    )
    return denied.length > 0 ? `You may not change ${fieldsNamed(denied)}.` : undefined
  }

  /** Story 995: of what comes with a copy, the pages and items the person may not open here. */
  const closedAlong = async (
    principal: Principal,
    found: Workspace,
    along: readonly Copied[],
  ): Promise<ReadonlySet<Copied>> => {
    const pages = along.filter(isCopiedPage)
    if (pages.length === 0) return new Set()
    const rows = await new NodeRepository(db, { workspace: found.id }).byKeys(
      pages.map((c) => c.page),
    )
    const open = await openableNodes(db, principal, rows, found.id)
    const theirs = new Set(
      rows.flatMap((row) => (open.has(row.id) ? [normaliseUuid(row.key)] : [])),
    )
    return new Set(pages.filter((c) => !theirs.has(normaliseUuid(c.page))))
  }

  /** Story 678: whether the person may change each file and page a copy writes, or why not. */
  const copyRights = async (
    principal: Principal,
    from: Workspace,
    to: Workspace,
    items: readonly Copied[],
    /** Those of them the person may not open, which a refusal does not name. */
    closed: ReadonlySet<Copied>,
  ) => {
    const files = items.filter((c): c is CopiedFile => !isCopiedPage(c)).map((c) => c.path)
    const own = fileRefusals(principal, Object.fromEntries(files.map((f) => [f, true])))
    if (own.length > 0) return json({ message: own[0], refusals: own }, 403)
    if (options.schema?.()?.codeLocked() && files.some((f) => CODE_FILE_AREAS.has(areaOfFile(f))))
      return refused('The site’s code is locked, so this file is not changed here.', 409)
    for (const page of items.filter(isCopiedPage)) {
      const said = await copyRefusal(principal, from, to, page)
      if (said) return refused(closed.has(page) ? COPY_CLOSED : said, 403)
    }
    return undefined
  }

  /**
   * Story 678: one item the workspace changed, copied into another open workspace the
   * person is in, as their own edits there, with what it needs that only this one has;
   * with `move`, then undone here, and what came along with it where nothing else here
   * uses it. `check` only says what it would bring and replace; without `confirm`, a copy
   * that brings or replaces anything is refused, saying what.
   */
  const copyChange = async (
    { found, usable }: Opened,
    principal: Principal,
    asked: Record<string, unknown>,
    client: Client,
  ): Promise<Response> => {
    if (!usable) return refused('Only its members change a workspace.', 403)
    const toKey = typeof asked.to === 'string' ? asked.to.trim() : ''
    if (toKey.toLowerCase() === MAIN_WORKSPACE_KEY) return refused(COPY_MAIN, 400)
    if (!toKey) return refused('Choose the workspace to copy it to.', 400)
    const to = UUID.test(toKey) ? await workspaces.asked(toKey) : undefined
    if (!to || (!mayUse(to, principal) && to.visibility !== 'editors'))
      return refused('There is no such workspace.', 404)
    if (!mayUse(to, principal)) return refused('Only its members change a workspace.', 403)
    if (to.id === found.id) return refused('Choose another workspace to copy it to.', 400)
    if (found.state === 'merged') return refused('This workspace was published already.', 409)
    if (to.state === 'merged') return refused(`${to.name} was published already.`, 409)
    if (to.sent) return refused(`${sentWords(to, false)}, so nothing is copied into it.`, 409)
    if (to.stagedReadOnly)
      return refused(
        to.stagedChanges
          ? `${to.name} holds a staged change, so nothing is copied into it.`
          : 'That is a change with no workspace, so nothing is copied into it.',
        409,
      )
    const move = asked.move === true
    if (move && found.sent) return refused(sentReadOnly(found), 409)
    if (move && found.stagedReadOnly) return refused(takenWhole(found), 409)
    const item = await copiedItem(found, principal, asked)
    if (item instanceof Response) return item
    let planned: CopyPlan
    try {
      planned = await copier.plan(found, to, item)
    } catch (error) {
      if (error instanceof CopyRefused) return refused(error.message, 409)
      throw error
    }
    const closed = await closedAlong(principal, found, planned.along)
    const rights = await copyRights(principal, found, to, [planned.item, ...planned.along], closed)
    if (rights) return rights
    if (move) {
      const below = isCopiedPage(item) ? await copier.pagesBelow(found, item.page) : []
      if (below.length > 0)
        return refused(
          `${item.name} has pages below it, so it can only be copied: ${await namesTold(db, principal, below, found.id)}.`,
          409,
        )
      const using = isCopiedPage(item) ? [] : await copier.pagesOfType(found, item.path)
      if (using.length > 0)
        return refused(
          `${item.name} is used by ${await namesTold(db, principal, using, found.id)}, so it can only be copied.`,
          409,
        )
    }
    const schema = options.schema?.()
    const shownItem = (c: Copied) =>
      isCopiedPage(c)
        ? { page: c.page, name: c.name }
        : { path: schema?.shown(c.path) ?? c.path, name: c.name }
    const verb = move ? 'Move' : 'Copy'
    const comes = planned.along.filter((c) => !closed.has(c)).map((c) => c.name)
    const comesUnnamed = closed.size
    const said = {
      item: shownItem(item),
      to: { key: to.key, name: to.name },
      move,
      comes,
      comesUnnamed,
      replaces: planned.replaces,
    }
    if (asked.check === true) return json(said)
    if ((planned.along.length > 0 || planned.replaces) && asked.confirm !== true)
      return json(
        {
          message: `${verb} ${item.name} to ${to.name}?`,
          refusals: [
            ...comes.map((name) => `${name} comes too.`),
            ...(comesUnnamed > 0
              ? [`${namesJoined([], comesUnnamed)} ${comesUnnamed === 1 ? 'comes' : 'come'} too.`]
              : []),
            ...(planned.replaces
              ? [`${to.name} already changed ${item.name}. Its change will be replaced.`]
              : []),
          ],
          ...said,
        },
        409,
      )
    // Read before the copy reads them, so an edit saved between the two counts as one made since.
    const stood = new Map<Copied, string>()
    if (move)
      for (const c of [planned.item, ...planned.along])
        stood.set(
          c,
          isCopiedPage(c)
            ? await copier.pageStands(found, c)
            : await copier.fileStands(found, c.path),
        )
    try {
      await copier.apply(found, to, planned)
    } catch (error) {
      if (error instanceof CopyRefused)
        return refused(
          [...closed].some((c) => isCopiedPage(c) && c.page === error.item)
            ? COPY_CLOSED_THERE
            : error.message,
          409,
        )
      if (error instanceof WorkspaceRefusedError) return refused(error.message, 409)
      if (error instanceof DefinitionsRefused) {
        const why = (await problemsTold(db, principal, error, to.id)).map((p) => p.message)
        return json(
          { message: `${item.name} can't be copied: ${why.join('; ')}`, refusals: why },
          409,
        )
      }
      if (error instanceof UnknownPropertyError || error instanceof UnknownLanguageError)
        return refused(error.message, 409)
      throw error
    }
    if (isCopiedPage(item)) await workspaces.settled(to.id, { key: item.page })
    if (schema && [item, ...planned.along].some((c) => !isCopiedPage(c))) {
      const still = (await schema.plan(to.id)).conflicts.map((c) => c.path)
      await workspaces.settled(to.id, { files: { keep: still } })
    }

    const kept: string[] = []
    const changedSince: string[] = []
    /** Undone here once it is there, unless it was saved here meanwhile. */
    const goes = async (c: Copied): Promise<boolean> => {
      const before = stood.get(c)
      const undone = isCopiedPage(c)
        ? await undoPage(found, principal, c.page, before)
        : await undoFile(found, principal, schema?.shown(c.path) ?? c.path, before)
      if (!(undone instanceof Response)) return true
      kept.push(told(c))
      const now = isCopiedPage(c)
        ? await copier.pageStands(found, c)
        : await copier.fileStands(found, c.path)
      if (now !== before) changedSince.push(told(c))
      return false
    }
    const told = (c: Copied) => (closed.has(c) ? HIDDEN_ITEM : c.name)
    if (move) {
      await reached('move:copied')
      const gone = await goes(planned.item)
      // What came along goes from here where nothing left here needs it: a type its pages
      // still use is refused by the undo itself, and kept.
      const along = [...planned.along].reverse()
      const ordered = [
        ...along.filter((c) => isCopiedPage(c) || !c.path.endsWith('.tsx')),
        ...along.filter((c) => !isCopiedPage(c) && c.path.endsWith('.tsx')),
      ]
      const files = new WorkspaceFileRepository(db)
      for (const c of ordered) {
        if (isCopiedPage(c)) {
          if (await copier.stillNamed(found, c.page, gone && isCopiedPage(item) ? item.page : ''))
            kept.push(told(c))
          else await goes(c)
          continue
        }
        const sibling = c.path.endsWith('.tsx') ? c.path.replace(/\.tsx$/, '.type.ts') : undefined
        const typeStays =
          sibling !== undefined && ((await files.held(found.id, sibling))?.text ?? null) !== null
        if (typeStays || (await copier.stillImported(found, c.path))) kept.push(c.name)
        else await goes(c)
      }
      await options.comments?.()?.settle(principal, found)
    }

    const named = comes.map((n) => `"${n}"`)
    const brought =
      planned.along.length === 0
        ? ''
        : `, with ${comesUnnamed > 0 ? namesJoined(named, comesUnnamed) : named.join(', ')}`
    const past = move ? 'Moved' : 'Copied'
    await audit(principal, verb, found, `${past} "${item.name}" to "${to.name}"${brought}`, client)
    await audit(
      principal,
      verb,
      to,
      `${past} "${item.name}" from "${found.name}"${brought}`,
      client,
    )
    return json({
      copied: shownItem(item),
      to: said.to,
      move,
      comes,
      comesUnnamed,
      replaced: planned.replaces,
      kept,
      changedSince,
    })
  }

  /** Story 679: the files the workspace changed that Main has changed since, by key. */
  const filesBehind = async (found: Workspace): Promise<Set<string>> =>
    (await options.schema?.()?.behindMain(found.id)) ?? new Set()

  /** Story 679: the page or file a request names, as the workspace changed it, or why not. */
  const changedItem = async (
    found: Workspace,
    principal: Principal,
    asked: { page?: unknown; path?: unknown },
  ): Promise<Response | UpdatedItem> => {
    const page = typeof asked.page === 'string' ? asked.page.trim() : ''
    const path = typeof asked.path === 'string' ? asked.path.trim() : ''
    if (page) {
      const resolved = await resolveNamed(db, principal, [ObjectTypes.Document], page, found.id)
      if (!resolved.ok) return notChanged(page, resolved)
      const node = resolved.node
      const kind = node.objectType ? KIND_OF[node.objectType] : undefined
      const key = normaliseUuid(node.key)
      const listed = (await workspaces.changes(found.id)).filter((c) => c.key === key)
      if (!kind || listed.length === 0)
        return refused('The workspace has not changed that page.', 404)
      return { page: key, kind, nodeId: Number(node.id), name: listed[0]?.name || key }
    }
    if (!path) return refused('Name the page or the file.', 400)
    const schema = options.schema?.()
    if (!schema) return refused('There is no such file here.', 404)
    const key = schema.keyFor(path)
    if (!isPlainKey(key)) return refused('That file is not in one place.', 400)
    const change = (await new WorkspaceFileRepository(db).changes(found.id, key)).find(
      (c) => c.path === key,
    )
    if (!change) return refused('The workspace has not changed that file.', 404)
    return { path: key, name: fileName(keptText(change), key) }
  }

  /** Story 679: a page as the workspace's merge reads it, with its properties' names. */
  const pageAgainstMain = async (found: Workspace, item: UpdatedPage) => {
    const docs = new DocumentRepository(db, { nodeState: options.nodeState })
      .ofKind(item.kind)
      .inWorkspace(found.id)
    const [merge] = await docs.workspaceMergePages([item.nodeId])
    const names = new Map<string, string>()
    if (merge)
      for (const p of await new ContentTypeRepository(db, {
        workspace: { id: found.id, key: found.key },
        kind: item.kind === 'media' ? 'media' : 'document',
      })
        .resolveProperties(merge.contentTypeKey)
        .catch(() => []))
        names.set(p.alias, p.name)
    for (const { value, property } of merge?.fields ?? [])
      if (value && property && !names.has(value.alias)) names.set(value.alias, property.name)
    const behind =
      merge !== undefined &&
      !merge.made &&
      merge.sharedHead !== null &&
      merge.baseEvent !== null &&
      (merge.sharedHead > merge.baseEvent || merge.kept !== undefined)
    return { docs, merge, names, behind }
  }

  /**
   * Story 679: what one item the workspace changed differs from Main's by, field by field
   * or block by block, for the Changes view; and where Main changed it since, what both
   * changed apart, for the update view to ask.
   */
  const changeDiff = async (
    found: Workspace,
    principal: Principal,
    asked: URLSearchParams,
  ): Promise<Response> => {
    const item = await changedItem(found, principal, {
      page: asked.get('page') ?? undefined,
      path: asked.get('path') ?? undefined,
    })
    if (item instanceof Response) return item
    if (isUpdatedPage(item)) {
      const hidden = await valuesRefused(principal, found, item)
      if (hidden) return hidden
      const { merge, names, behind } = await pageAgainstMain(found, item)
      return json({
        item: { page: item.page, name: item.name },
        code: false,
        changedInMain: behind,
        cards: merge ? pageCards(merge.fields, names) : [],
        clashes: merge && behind ? pageClashes(merge.fields, names) : [],
      })
    }
    const schema = options.schema?.() as WorkspaceSchema
    const against = await schema.fileAgainstMain(found.id, item.path)
    const asking = against?.behind ? await schema.fileClashes(found.id, item.path) : undefined
    return json({
      item: { path: schema.shown(item.path), name: item.name },
      // One answered with a side alone, never with a text.
      code: !(await schema.isBytes(found.id, item.path)),
      changedInMain: against?.behind === true,
      cards: shownCards(item.path, against ? fileCards(against.now, against.mine) : []),
      clashes: shownCards(item.path, asking?.clashes ?? []),
    })
  }

  /**
   * Story 679: Main's changes brought into one item the workspace changed, by someone who
   * may change it there: a file merged as *Update from Main* merges it, a page field by
   * field, beginning again from Main's latest. Where both changed the same lines or field,
   * each is answered (`answers`, by clash, or `keep` for all); unanswered, nothing changes
   * and the clashes are named. Recorded in the audit log under the workspace.
   */
  const updateChange = async (
    { found, usable }: Opened,
    principal: Principal,
    asked: Record<string, unknown>,
    client: Client,
  ): Promise<Response> => {
    if (!usable) return refused('Only its members change a workspace.', 403)
    if (found.state === 'merged') return refused('This workspace was published already.', 409)
    if (found.stagedReadOnly) return refused(takenWhole(found), 409)
    const keep = asked.keep === 'mine' ? 'mine' : asked.keep === 'main' ? 'theirs' : undefined
    if (asked.keep !== undefined && !keep) return refused('Keep "mine" or "main".', 400)
    const item = await changedItem(found, principal, asked)
    if (item instanceof Response) return item
    const clashed = (
      clashes: readonly UpdateCard[],
      message = `Main and this workspace both changed ${item.name}. Choose which to keep for each.`,
    ) =>
      json(
        {
          message,
          refusals: clashes.map((c) => c.field),
          clashes,
        },
        409,
      )
    const upToDate = refused(`${item.name} is up to date with Main.`, 409)
    if (isUpdatedPage(item)) {
      const chain = (await chainsOf(db, [item.nodeId])).get(item.nodeId) ?? []
      if (!mayChangeAt(principal, item.kind, chain, ['update']))
        return refused(`You may not change the ${KIND_WORDS[item.kind]} "${item.name}".`, 403)
      const hidden = await valuesRefused(principal, found, item)
      if (hidden) return hidden
      const { docs, merge, names, behind } = await pageAgainstMain(found, item)
      if (!merge || !behind) return upToDate
      const clashes = pageClashes(merge.fields, names)
      const given = answersOf(asked.answers, false)
      const answers: Record<string, 'mine' | 'theirs'> = {}
      for (const c of clashes) {
        const answer = keep ?? given[c.id]
        if (answer === 'mine' || answer === 'theirs') answers[c.id] = answer
      }
      const unanswered = clashes.filter((c) => !(c.id in answers))
      if (unanswered.length > 0) return clashed(unanswered)
      try {
        if (!(await docs.rebaseWorkspacePage(item.page, answers, againstOf(asked.against))))
          return upToDate
      } catch (error) {
        if (error instanceof AnswerOutdatedError) {
          const now = await pageAgainstMain(found, item)
          const again = now.merge ? pageClashes(now.merge.fields, now.names) : []
          return clashed(
            again.filter((c) => error.fields.includes(c.id)),
            error.message,
          )
        }
        if (error instanceof WorkspaceRefusedError) return refused(error.message, 409)
        throw error
      }
      await workspaces.settled(found.id, { key: item.page })
    } else {
      const schema = options.schema?.() as WorkspaceSchema
      const own = fileRefusals(principal, { [item.path]: true }, !!found.stagedChanges)
      if (own.length > 0) return json({ message: own[0], refusals: own }, 403)
      if (schema.codeLocked() && CODE_FILE_AREAS.has(areaOfFile(item.path)))
        return refused('The site’s code is locked, so this file is not changed here.', 409)
      const asking = await schema.fileClashes(found.id, item.path)
      if (!asking) return upToDate
      const given = answersOf(asked.answers, true)
      const answers: Record<string, UpdateAnswer> = {}
      for (const c of asking.clashes) {
        const answer = keep ?? given[c.id]
        if (answer !== undefined) answers[c.id] = answer
      }
      if (
        Object.values(answers).some(
          (a) => typeof a === 'object' && /^(<{7}|={7}|>{7})/m.test(a.text),
        )
      )
        return refused('The text still holds conflict markers.', 400)
      if (
        Object.values(answers).some((a) => typeof a === 'object') &&
        (await schema.isBytes(found.id, item.path))
      )
        return refused(oneOrTheOther(item.path), 400)
      if (
        Object.values(answers).some((a) => typeof a === 'object') &&
        !mayWriteText(principal, item.path)
      )
        return refused(ROWS_HIDDEN, 403)
      let done: Awaited<ReturnType<WorkspaceSchema['updateFile']>>
      try {
        done = await schema.updateFile(
          { id: found.id, key: found.key },
          item.path,
          answers,
          againstOf(asked.against),
        )
      } catch (error) {
        if (!(error instanceof DefinitionsRefused)) throw error
        const why = (await problemsTold(db, principal, error, found.id)).map((p) => p.message)
        return json(
          { message: `${item.name} can't be updated from Main: ${why.join('; ')}`, refusals: why },
          409,
        )
      }
      if (done === false) return upToDate
      if (done !== true)
        return clashed(
          shownCards(item.path, done.unanswered),
          done.outdated ? new AnswerOutdatedError([]).message : undefined,
        )
      const still = (await schema.plan(found.id)).conflicts.map((c) => c.path)
      await workspaces.settled(found.id, { files: { keep: still } })
    }
    await audit(principal, 'Update', found, `Updated "${item.name}" from Main`, client)
    const schema = options.schema?.()
    return json({
      updated: isUpdatedPage(item)
        ? { page: item.page, name: item.name }
        : { path: schema?.shown(item.path) ?? item.path, name: item.name },
    })
  }

  /** The names of the pages above each page, from the top, by key, as the workspace has them. */
  const placesOf = async (workspaceId: number, keys: readonly string[]) => {
    const out = new Map<string, string[]>()
    if (keys.length === 0) return out
    const nodes = new NodeRepository(db, { workspace: workspaceId })
    const found = await nodes.byKeys([...keys])
    const ids = new Set(
      found.flatMap((n) =>
        String(n.path)
          .split(',')
          .map(Number)
          .filter((id) => id > 0 && id !== Number(n.id)),
      ),
    )
    const names = new Map<number, string>()
    for (const some of inChunks(ids))
      for (const row of await db.q
        .selectFrom('node')
        .select(['id', 'text'])
        .where('id', 'in', some)
        .execute())
        names.set(Number(row.id), String(row.text ?? ''))
    // A page's place is its pages above; any other kind's starts with the section it is in.
    const SECTIONS: Partial<Record<ChangeKind, string>> = { media: 'Media', element: 'Library' }
    for (const n of found) {
      const section = SECTIONS[(n.objectType && KIND_OF[n.objectType]) || 'document']
      out.set(normaliseUuid(n.key), [
        ...(section ? [section] : []),
        ...String(n.path)
          .split(',')
          .map(Number)
          .filter((id) => id > 0 && id !== Number(n.id))
          .map((id) => names.get(id) ?? ''),
      ])
    }
    return out
  }

  /** The page a bottom bar is about: its key, null for one being made; undefined where none is named. */
  const pageAsked = (asked: URLSearchParams): string | null | undefined => {
    const page = asked.get('page')
    if (page) return UUID.test(page) ? normaliseUuid(page) : undefined
    const parent = asked.get('parent') ?? ''
    if ((parent !== '' && !UUID.test(parent)) || !UUID.test(asked.get('type') ?? ''))
      return undefined
    return null
  }

  /** Story 716: the workspaces this person could save into from Main: open, theirs to change and not waiting for approval. */
  const openInto = async (principal: Principal) =>
    (await workspaces.forUser(principal.id, principal.groupKeys)).filter(
      (w) => w.state === 'open' && !w.sent && !w.stagedReadOnly && mayUse(w, principal),
    )

  /** Those workspaces, each with whose it is, how many changes it holds and whether one is to this page. */
  const savedInto = async (
    principal: Principal,
    page: string | null,
    /** Story 720: an item of a kind, by the name its tree knows it by, in place of a page. */
    item?: string,
  ) => {
    const open = await openInto(principal)
    const owners = await new UserRepository(db).byKeys(open.map((w) => w.ownerKey))
    const files = new WorkspaceFileRepository(db)
    const out = []
    for (const w of open) {
      const changes = await workspaces.changes(w.id)
      const changedFiles = (await files.changes(w.id)).filter((c) => !isWorkflowKey(c.path))
      out.push({
        key: w.key,
        name: w.name,
        mine: w.ownerKey === normaliseUuid(principal.id),
        owner: owners.find((u) => normaliseUuid(u.key) === w.ownerKey)?.name ?? '',
        changes: changes.length + changedFiles.length,
        changesThis:
          item !== undefined
            ? markedIn((await workspaceMarks(db, w.id)).items, item)
            : page !== null && changes.some((c) => normaliseUuid(c.key) === page),
      })
    }
    // Story 1114: those already changing the item first, each part newest first.
    return out.sort((a, b) => Number(b.changesThis) - Number(a.changesThis))
  }

  /**
   * Story 777: what every bar is told of workspaces to save into: whether there is one as the item
   * opens, and the list itself (`list`) only once *Save into workspace* is chosen, since it reads
   * every one's changes.
   */
  const intoShown = async (
    principal: Principal,
    list: boolean,
    page: string | null,
    item?: string,
  ) => {
    if (!list) return { into: (await openInto(principal)).length > 0 }
    const found = await savedInto(principal, page, item)
    return { into: found.length > 0, workspaces: found }
  }

  /** The bar of an item open in Main: nothing is saved there, and it is told of workspaces to save into. */
  const saveChoices = async (
    principal: Principal,
    list: boolean,
    page: string | null,
    item?: string,
  ) =>
    json({
      covered: true,
      saveInMain: false,
      withoutApproval: false,
      publish: 'keep',
      ...(await intoShown(principal, list, page, item)),
    })

  /**
   * Stories 784 and 1118: the workspaces and changes that change an item Main holds, as `touched`
   * answers them: the person's own, and other people's by whose, naming one only where the person
   * may open it; each with what it does to the item, how it stands and its time.
   */
  const draftsOf = async (principal: Principal, item: string) => {
    const [node] = (await new NodeRepository(db).byKeys([item])).filter((one) => !one.workspaceId)
    const kind = node?.objectType ? KIND_OF[node.objectType] : undefined
    const { mine, others } = node
      ? await workspaces.drafts(node.id, {
          key: principal.id,
          groupKeys: principal.groupKeys,
        })
      : { mine: [], others: [] }
    const told = others.length > 0 && (await readsOf(db, principal).page(item))
    const all = [...mine, ...(told ? others : [])]
    const owners = await new UserRepository(db).byKeys(all.map((d) => d.workspace.ownerKey))
    const me = normaliseUuid(principal.id)
    const items = []
    const changes = []
    const own = []
    for (const { workspace: w, at } of all) {
      const [done] = await doneIn(
        db,
        w.id,
        await workspaces.changes(w.id),
        kind ? [{ key: normaliseUuid(item), kind }] : [],
      )
      const time = timeOf(w)
      const owned = w.ownerKey === me
      const said = {
        owner: owners.find((u) => normaliseUuid(u.key) === w.ownerKey)?.name ?? 'someone',
        does: done?.did ?? 'edited',
        state: changeStateOf(w),
        stands: standsOf(w),
        ...(time ? { goLive: { at: time.at.toISOString() } } : {}),
        at: at.toISOString(),
      }
      const named = { key: w.key, name: w.name }
      if (w.changeOnly) {
        // Story 1148: a change with no workspace, its name only to who may act on it.
        const acts = principal.isAdmin || mayUse(await acting(w, principal), principal)
        changes.push({ ...said, mine: owned, ...(acts ? { change: named } : {}) })
      } else if (mine.some((d) => d.workspace.id === w.id))
        own.push({ ...said, workspace: named, owned })
      else
        items.push({
          ...said,
          ...(w.visibility === 'editors' || principal.isAdmin ? { workspace: named } : {}),
        })
    }
    return { items, changes, mine: own }
  }

  /**
   * Story 1118: how pages of Main stand, for *Publish…* and *Unpublish…*: live or not, in each
   * language the person works in, and whether they may do each in a workspace.
   */
  const standInMain = async (principal: Principal, pages: readonly string[]) => {
    const wanted = [...new Set(pages.map(normaliseUuid))]
    const nodes = (await new NodeRepository(db).byKeys(wanted)).filter(
      (node) => node.objectType === ObjectTypes.Document && !node.workspaceId && !node.trashed,
    )
    const ids = nodes.map((node) => node.id)
    const chains = await chainsOf(db, ids)
    const live = await new DocumentRepository(db).liveInMain(ids)
    const items = []
    for (const key of wanted) {
      const node = nodes.find((one) => sameKey(one.key, key))
      const stands = node && live.get(node.id)
      const chain = (node && chains.get(node.id)) ?? []
      if (!stands || !mayChangeAt(principal, 'document', chain, ['read'])) continue
      const cultures = stands.cultures.filter(({ culture }) =>
        hasCultureAccess(principal, [culture]),
      )
      const worksInIt = stands.cultures.length === 0 || cultures.length > 0
      const changes = worksInIt && mayChangeAt(principal, 'document', chain, ['update'])
      const may = (act: 'publish' | 'unpublish') =>
        worksInIt && mayChangeAt(principal, 'document', chain, [act])
      const [unpublish, bringBack] = [may('unpublish'), may('publish')]
      items.push({
        key,
        live: stands.live,
        cultures,
        may: { unpublish, bringBack },
        asks: { unpublish: changes && !unpublish, bringBack: changes && !bringBack },
      })
    }
    return items
  }

  /** Story 730: a link's refusal, or an answer to its conflict staging would not take. */
  const linkRefused = (error: unknown): Response => {
    if (!(error instanceof LinkRefused)) throw error
    return refused(error.message, error.status)
  }
  const notTaken = (outcome: StageOutcome | undefined, missing: string) =>
    !outcome
      ? refused(missing, 404)
      : outcome.refused || outcome.conflicts.length > 0
        ? json(
            {
              message: outcome.conflicts[0]?.says ?? 'It could not be taken.',
              refusals: outcome.conflicts.map((c) => c.says),
            },
            409,
          )
        : undefined

  /** Merging, a page's conflict and a pending item all need a merge that can still happen. */
  const mergeable = async (found: Workspace) => {
    const merging = options.merge?.()
    if (!merging) return refused('Publishing is not available here.', 404)
    if (found.state === 'merged') return refused('This workspace was published already.', 409)
    if ((await new WorkspaceFileRepository(db).leftBehind(found.id)).length > 0)
      return refused(LEFT_BEHIND.detail, 409)
    return merging
  }

  /**
   * Story 543: a staged change merges on a locked site, as the change it is; a workspace
   * opened before the site was locked does not.
   */
  const lockedMerge = (chosen: readonly Workspace[]) =>
    options.locked?.() && chosen.some((one) => !one.stagedChanges)
      ? lockedRefusal(options.editedAt?.())
      : undefined

  /** The merge and discard a command line's `--merge` asked of the site, as it did before story 785. */
  const asRequest = ({ ipAddress, forwardedFor }: Client): Client => ({ ipAddress, forwardedFor })

  /** Story 785: the publishing request, with what it needs of these routes, for one caller. */
  const publishingFor = (client: Client) =>
    createPublishing({
      db,
      origin: {
        source: client.source ?? 'request',
        ipAddress: client.ipAddress,
        forwardedFor: client.forwardedFor,
      },
      documents: (workspace, toAsk) => options.documents?.(workspace, toAsk),
      elements: (workspace) => options.elements?.(workspace),
      workspacesRefusal: (principal) =>
        hasSection(principal, 'site')
          ? undefined
          : 'Workspaces are for people who look after content.',
      usable: async (key, principal, whole) => {
        const named = UUID.test(key) ? await workspaces.asked(key) : undefined
        const found = named && (await acting(named, principal))
        if (!found || !(mayUse(found, principal) || principal.isAdmin))
          return 'There is no such workspace.'
        if (found.state === 'merged') return 'This workspace was published already.'
        if (whole && (found.approvedAt || found.goLive)) return found
        if (found.sent) return sentReadOnly(found)
        if (!whole && found.changeOnly) return editedWhere(found)
        return found
      },
      open: async (name, principal) => {
        const opened = await workspaces.open({ name, ownerKey: principal.id })
        await options.schema?.()?.snapshot(opened.id)
        await audit(principal, 'Open', opened, `Opened "${opened.name}"`, client)
        return opened
      },
      discard: async (found, principal) => {
        const files = await filesNamedBy(db, found.id)
        await workspaces.discard(found.id, principal.id)
        options.onClosed?.(found.key)
        options.onDiscardedFiles?.(files)
        await audit(principal, 'Discard', found, `Discarded "${found.name}"`, asRequest(client))
      },
      asChange: (name, principal, work) =>
        oneStep(
          {
            name,
            owner: { key: principal.id, name: principal.name },
            from: {
              source: client.source ?? 'request',
              ipAddress: client.ipAddress,
              forwardedFor: client.forwardedFor,
            },
          },
          work,
          { refused: ({ outcome }) => outcome !== 'done' },
        ),
      merge: async (found, principal, asked) => {
        const fresh = {
          ...((await workspaces.byKey(found.key)) ?? found),
          ...(found.asPublished ? { asPublished: true } : {}),
        }
        const merging = await mergeable(fresh)
        const answered =
          merging instanceof Response
            ? merging
            : (lockedMerge([fresh]) ??
              (await (fresh.approvedAt
                ? mergeApproved(fresh, principal, asked.rehearse ? { rehearse: true } : {})
                : mergeNow(
                    merging,
                    [fresh],
                    principal,
                    {
                      accept: asked.accept,
                      ...(asked.rehearse ? { rehearse: true } : {}),
                    },
                    asRequest(client),
                  ))))
        return {
          status: answered.status,
          body: ((await answered.json().catch(() => ({}))) ?? {}) as Record<string, unknown>,
        }
      },
      schedule: async (found, principal, asked) => {
        const answered =
          lockedMerge([found]) ??
          (await scheduleOne(
            found,
            principal,
            { accept: asked.accept, rehearse: asked.rehearse },
            asked.at,
          ))
        return {
          status: answered.status,
          body: ((await answered.json().catch(() => ({}))) ?? {}) as Record<string, unknown>,
        }
      },
      alreadyChanges: async (found, page) =>
        (await workspaces.changes(found.id)).some((c) => sameKey(c.key, page))
          ? alreadyChanges(found.name)
          : undefined,
      covered: (found) => coveredByWorkflow(found),
      send: async (principal, found, asked) => {
        const at = { at: asked.at, accept: asked.accept }
        const sent = asked.check
          ? await requests.check(principal, found, at)
          : await requests.send(principal, found, {
              ...at,
              ...(asked.note ? { note: asked.note } : {}),
            })
        return {
          workflows:
            'workflows' in sent
              ? sent.workflows.map((w) => ('workflow' in w ? w.workflow.name : w.name))
              : [],
        }
      },
      mergeWithoutApproval: async (principal, found, asked) => {
        const done = await requests.mergeWithoutApproval(principal, found, asked)
        return { changeId: done.request?.changeKey ?? null, warnings: done.warnings ?? [] }
      },
      workflowsOf: async (found) =>
        (await requests.coverage(found)).workflows.map((w) => w.workflow.name),
    })

  /** The workspaces that hold what someone had in Main, which they have not been told of. */
  const movedOf = async (principal: Principal) =>
    (await workspaces.allMovedFromMain()).filter(
      (w) =>
        w.ownerKey === normaliseUuid(principal.id) &&
        mayUse(w, principal) &&
        !w.movedFromMain?.told.includes(normaliseUuid(principal.id)),
    )

  const routes = routeTable<Call>([
    // What the back office asks at sign-in (story 380). Answered for everyone: whoever may not
    // work in one is told so rather than refused.
    read('mine', async ({ principal }) => {
      const locked = options.locked?.() === true
      return json({
        // Story 384: whether the switch shows at all; story 650: Merge is each workspace's.
        enabled: hasSection(principal, 'site'),
        // Story 388: what the back office shows each item as, and where it links.
        contentLocked: locked,
        editedAt: locked ? (options.editedAt?.() ?? null) : null,
        // Read by a command line of 0.117.0.
        mainWorkspaceOnly: true,
      })
    }),

    // Story 841: whether a tab may go on in its workspace (`of`), or what the browser's preview
    // shows (`preview=true`). One published says so to those in it; any other reason is `gone`.
    read(
      'standing',
      guarded(async ({ request, principal }) => {
        const query = new URL(request.url).searchParams
        const previewed = query.get('preview') === 'true'
        const key = previewed ? await options.previewGone?.(request) : query.get('of')
        if (previewed && !key) return json({ state: 'open' })
        const found = key && UUID.test(key) ? await workspaces.byKey(key) : undefined
        if (found && found.state !== 'open' && mayUse(found, principal))
          return json({ state: 'published', ...(previewed ? { key, name: found.name } : {}) })
        const open =
          !previewed &&
          found?.state === 'open' &&
          (mayUse(found, principal) || (await looksRound(principal, found)))
        return json({ state: open ? 'open' : 'gone', ...(previewed ? { key } : {}) })
      }),
    ),

    // Story 1121: where the drafts someone had in Main went at the upgrade, until they have been told;
    // and (story 1122) how many of their pages' times wait as scheduled changes.
    read(
      'moved',
      guarded(async ({ principal }) => {
        const all = await movedOf(principal)
        const mine = all.filter((w) => w.movedFromMain?.what === 'drafts')
        return json({
          scheduled: all.length - mine.length,
          workspaces: await Promise.all(
            mine.map(async (w) => {
              const keys = [...new Set((await workspaces.changes(w.id)).map((c) => c.key))]
              const nodes = await new NodeRepository(db).byKeys(keys.filter((k) => UUID.test(k)))
              return {
                key: w.key,
                name: w.name,
                items: keys.length,
                pages: nodes.filter((n) => n.objectType === ObjectTypes.Document).length,
              }
            }),
          ),
        })
      }),
    ),
    write(
      'POST',
      'moved',
      'allowed',
      guarded(async ({ principal }) => {
        for (const w of await movedOf(principal)) await workspaces.toldOfMoved(w.id, principal.id)
        return new Response(null, { status: 204 })
      }),
    ),

    // Story 1118: how pages stand in Main: `?page=<key>&page=<key>`, a hundred at most.
    read(
      'in-main',
      guarded(async ({ request, principal }) => {
        const asked = new URL(request.url).searchParams.getAll('page')
        if (asked.length === 0 || asked.length > 100 || !asked.every((page) => UUID.test(page)))
          return refused('Name up to a hundred pages by their keys.', 400)
        return json({ items: await standInMain(principal, asked) })
      }),
    ),

    // Story 716: an item open in Main, and the workspaces it could be saved into, which
    // `workspaces=true` lists (story 777). `?page=<key>` for a page Main holds,
    // `?parent=<key>&type=<key>` for one being made, `?kind=` and `item=` for the rest.
    read(
      'save-choices',
      guarded(async ({ request, principal }) => {
        const asked = new URL(request.url).searchParams
        const kind = asked.get('kind')
        const list = asked.get('workspaces') === 'true'
        if (kind !== null)
          return KINDS_SAVED.has(kind)
            ? saveChoices(principal, list, null, asked.get('item') ?? '')
            : refused('Name media, library, types or settings.', 400)
        const page = pageAsked(asked)
        if (page === undefined) return refused('Name the page, or its parent and type.', 400)
        return saveChoices(principal, list, page)
      }),
    ),

    read(
      '',
      guarded(async ({ request, principal }) => {
        const all = new URL(request.url).searchParams.get('all') === 'true'
        if (all && !principal.isAdmin) return refused('Only an administrator lists them all.', 403)
        const mine = all
          ? await workspaces.all()
          : await workspaces.forUser(principal.id, principal.groupKeys)
        const every: Workspace[] = []
        for (const one of all ? [] : await workspaces.all())
          every.push(await acting(one, principal))
        // Story 384: and those their owners show to every editor.
        const shown = every.filter(
          // An administrator sees every one, whoever it is shared with.
          (w) =>
            (w.visibility === 'editors' || principal.isAdmin) &&
            w.state === 'open' &&
            !mayUse(w, principal),
        )
        // Story 667: one waiting on this person's decision, to look round in the back office.
        const reviewing = new Set<number>()
        for (const w of every)
          if (w.state === 'open' && !mayUse(w, principal) && (await looksRound(principal, w)))
            reviewing.add(w.id)
        const theirs = every.filter((w) => w.actsFor && !mine.some((m) => m.id === w.id))
        const found = [
          ...mine,
          ...shown,
          ...theirs,
          ...every.filter((w) => reviewing.has(w.id) && !shown.includes(w)),
        ]
        // Story 1148: those that are workspaces first, so a name finds one of them before a change.
        const listed = [...found.filter((w) => !w.changeOnly), ...found.filter((w) => w.changeOnly)]
        const counts = await workspaces.conflictCounts(listed.map((w) => w.id))
        const links = await linkedNames()
        const intoOne = await releasable(principal)
        // Story 664: asked only of those this person could otherwise merge.
        const stored = await readWorkflows(db)
        const covered = new Set<number>()
        for (const w of listed)
          if (mayMerge(w, principal, mayApply) && (await coveredByWorkflow(w, stored)))
            covered.add(w.id)
        const sent = new Map<number, { owner: string; changes: number }>()
        const asked = listed.filter((w) => w.sent)
        const owners = new Map(
          (await new UserRepository(db).byKeys([...new Set(asked.map((w) => w.ownerKey))])).map(
            (u) => [normaliseUuid(u.key), u.name],
          ),
        )
        const times = await scheduledViews(listed, principal)
        const changesSaid = await changesOfWorkspaces(db, listed)
        const heldFiles = new WorkspaceFileRepository(db)
        for (const w of asked)
          sent.set(w.id, {
            owner: owners.get(w.ownerKey) ?? 'Its owner',
            changes:
              (await workspaces.changes(w.id)).length + (await heldFiles.changes(w.id)).length,
          })
        // Story 447: Main first, so a list of places to work starts with it.
        return json({
          items: [
            MAIN_VIEW,
            ...listed.map((w) => ({
              ...viewOf(w, principal, counts.get(w.id) ?? 0, mayApply, covered.has(w.id), intoOne),
              ...changeSaid(changesSaid.get(w.id)),
              ...linkedTo(w, links),
              ...(times.has(w.id) ? { goLive: times.get(w.id) } : {}),
              ...(reviewing.has(w.id) ? { reviewing: true } : {}),
              ...sent.get(w.id),
            })),
          ],
        })
      }),
    ),
    write(
      'POST',
      '',
      'content',
      guarded(async ({ principal, client, body }) => {
        if (options.locked?.()) {
          const at = options.editedAt?.()?.trim()
          return json(
            {
              message: at
                ? editedAtDetail(at)
                : `${CONTENT_LOCKED.title}: a workspace is opened where its content is made.`,
              code: LOCKED_CODE,
              ...(at ? { editedAt: at } : {}),
            },
            409,
          )
        }
        const asked = await body()
        const given = nameOf(asked)
        if (!given) return refused('A workspace needs a name of up to 255 characters.', 400)
        // Story 1114: a number is added where the name is taken, for one nobody typed.
        const name = asked.free === true ? await workspaces.freeName(given) : given
        if (isMainName(name)) return refused(MAIN_NAME_TAKEN, 400)
        const opened = await workspaces.open({
          name,
          ownerKey: principal.id,
          ...privacyOf(asked),
          description: descriptionOf(asked) ?? null,
        })
        // Its copy of the schema files, the base its changes to them merge from (story 376).
        await options.schema?.()?.snapshot(opened.id)
        await audit(principal, 'Open', opened, `Opened "${name}"`, client)
        return json(await viewed(opened, principal), 201)
      }),
    ),

    // Story 451: who a workspace may be shared with, for anyone who may share one.
    any(
      'share-options',
      'allowed',
      guarded(async ({ request }) => {
        if (request.method !== 'GET') return new Response(null, { status: 405 })
        return json(await shareOptions(db))
      }),
    ),

    // Story 794: the routes named merge before, which do nothing and name the ones now.
    any(
      'merge',
      'allowed',
      guarded(() => goneFor('workspaces/publish')),
    ),
    any(
      ':key/merge/*member',
      'allowed',
      guarded(({ parts }) => goneFor(`workspaces/${parts()[0]}/publish`)),
    ),

    // Several published as one (story 380): `POST /publish { workspaces: [key], accept }`.
    // A staged change goes in here as the change it is (`lockedMerge`).
    write(
      'POST',
      'publish',
      'allowed',
      guarded(async ({ principal, client, body }) => {
        const merging = options.merge?.()
        if (!merging) return refused('Publishing is not available here.', 404)
        const asked = await body()
        if (
          Array.isArray(asked.workspaces) &&
          asked.workspaces.some(
            (k) => typeof k === 'string' && k.toLowerCase() === MAIN_WORKSPACE_KEY,
          )
        )
          return refused(SHARED_REFUSALS.publish as string, 400)
        const keys = Array.isArray(asked.workspaces)
          ? asked.workspaces.filter((k): k is string => typeof k === 'string' && UUID.test(k))
          : []
        const chosen: Workspace[] = []
        for (const k of new Set(keys.map(normaliseUuid))) {
          const named = await workspaces.asked(k)
          const one = named && (await acting(named, principal))
          if (!one || !(mayUse(one, principal) || principal.isAdmin || one.askedOf))
            return refused('There is no such workspace.', 404)
          if (one.state === 'merged') return refused(`"${one.name}" was published already.`, 409)
          if (one.release)
            return refused(
              keys.length > 1
                ? `"${one.name}": ${inReleaseWords(one.release)}`
                : inReleaseWords(one.release),
              409,
            )
          // Story 787: one approved is merged on its own approvals, never with others.
          if (one.approvedAt && new Set(keys.map(normaliseUuid)).size > 1)
            return refused(`"${one.name}" is approved: publish it on its own.`, 409)
          if (one.goLive && new Set(keys.map(normaliseUuid)).size > 1)
            return refused(`${sentWords(one)}: publish it on its own.`, 409)
          if (one.asks && keys.length > 1) return refused(ASKED_SAID.alone(one.name), 409)
          if (one.sent && !one.approvedAt && !one.goLive && !one.asks)
            return refused(`${sentWords(one)}.`, 409)
          chosen.push(one)
        }
        if (chosen.length === 0) return refused('Name the workspaces to publish.', 400)
        const [only] = chosen
        const given = only ? withTimesAsked(only, asked) : asked
        const at = timeAsked(given)
        if (at instanceof Response) return at
        if (at && chosen.length > 1) return refused('Schedule each workspace on its own.', 400)
        const until = only?.asks ? await untilAsked(only, principal, given, at) : undefined
        if (until instanceof Response) return until
        const locked = lockedMerge(chosen)
        if (locked) return locked
        if (at && only) return scheduleOne(only, principal, given, at, until)
        await workBegins()
        if (only?.approvedAt) return mergeApproved(only, principal, asked)
        return mergeNow(merging, chosen, principal, given, client, until)
      }),
    ),

    // Stories 384, 784 and 1118: the workspaces and changes that change an item (`draftsOf`).
    read(
      'touched/*page',
      guarded(async ({ principal, parts }) => {
        const [, ...named] = parts()
        const page = named[0]
        if (!page) return undefined
        if (named.length === 1 && UUID.test(page)) return json(await draftsOf(principal, page))
        // The command line names a page by its path too, `touched/Home/Visit`.
        const path = `/${named.join('/')}`
        const found = await resolveWithin(db, principal, [ObjectTypes.Document], path)
        if (!found.ok) return refused(describeRefFailure(path, found), 404)
        return json(await draftsOf(principal, found.node.key))
      }),
    ),

    // Story 383: every workspace still open, staged changes included, and those idle too long cleared.
    any(
      'pending/*what',
      'content',
      guarded(async ({ request, principal, client, parts, body }) => {
        const [, what, ...more] = parts()
        if (more.length > 0) return undefined
        if (!principal.isAdmin) return refused('Only an administrator looks after them all.', 403)
        const open = await pendingWorkspaces(db)
        if (what === undefined && request.method === 'GET') return json({ items: open })
        if (what === 'discard' && request.method === 'POST') {
          const days = Number((await body()).olderThanDays)
          if (!Number.isFinite(days) || days < 0)
            return refused('Say how many days old, as olderThanDays.', 400)
          const before = Date.now() - days * 86_400_000
          const discarded: string[] = []
          const left: Array<{ key: string; name: string; why: string }> = []
          for (const one of open) {
            if (new Date(one.lastActivity).getTime() >= before) continue
            const found = await workspaces.byKey(one.key)
            // Someone came back to it while others were cleared.
            if (found?.state !== 'open' || found.updatedAt.getTime() >= before) continue
            // Story 968: left where its own owner may not discard it either.
            const why = inUseWords(found) ?? (await usedElsewhere(found, principal))
            if (why) {
              left.push({ key: found.key, name: found.name, why })
              continue
            }
            const files = await filesNamedBy(db, found.id)
            await workspaces.discard(found.id, principal.id)
            options.onClosed?.(found.key)
            options.onDiscardedFiles?.(files)
            await audit(
              principal,
              'Discard',
              found,
              `Discarded "${found.name}", idle since ${one.lastActivity}`,
              client,
            )
            discarded.push(found.key)
          }
          return json({ discarded, left })
        }
        return new Response(null, { status: 405 })
      }),
    ),

    // Story 447: Main, which only reads, looks, and makes links to look at it.
    any(
      ':shared/*rest',
      'allowed',
      guarded(({ request, principal, client, parts, body }) => {
        const [key, sub, member] = parts()
        if (key?.toLowerCase() !== MAIN_WORKSPACE_KEY) return undefined
        return sharedRoute(request, principal, sub, member, body, client)
      }),
    ),

    // Story 557: a locked site throws away a change staged and never taken, and nothing else.
    write(
      'DELETE',
      ':key',
      'allowed',
      inOne(async ({ principal, client }, { found, owner }) => {
        if (options.locked?.() && !onlyStaged(found)) return lockedRefusal(options.editedAt?.())
        if (!owner && !principal.isAdmin)
          return refused(
            found.changeOnly
              ? 'Only who made it, or an administrator, discards it.'
              : 'Only its owner discards a workspace.',
            403,
          )
        const inUse = await usedElsewhere(found, principal)
        if (inUse) return refused(inUse, 409)
        const files = await filesNamedBy(db, found.id)
        await workspaces.discard(found.id, principal.id)
        options.onClosed?.(found.key)
        options.onDiscardedFiles?.(files)
        await audit(principal, 'Discard', found, `Discarded "${found.name}"`, client)
        return new Response(null, { status: 204 })
      }),
    ),
    any(
      ':key',
      'content',
      inOne(async ({ request, principal, client, body }, { found, owner }) => {
        if (request.method === 'GET') return json(await viewed(found, principal))
        if (request.method === 'PATCH') {
          if (!owner) return refused('Only its owner changes a workspace.', 403)
          const asked = await body()
          const known = ['name', 'description']
          if (found.changeOnly && Object.keys(asked).some((field) => !known.includes(field)))
            return refused(NOT_A_WORKSPACE, 409)
          // Story 384: who sees it, changed by its owner.
          const privacy = privacyOf(asked)
          await workspaces.setPrivacy(found.id, privacy)
          const description = descriptionOf(asked)
          if (description !== undefined) {
            await workspaces.setDescription(found.id, description)
            await audit(
              principal,
              'Describe',
              found,
              `Description of "${found.name}" changed`,
              client,
            )
          }
          if (Object.keys(privacy).length > 0)
            await audit(principal, 'Privacy', found, `Privacy of "${found.name}" changed`, client)
          // Its colour, chosen by its owner; null goes back to the one it is given.
          const colour = colourOf(asked)
          if (colour === false) return refused('A colour is #rrggbb, or null.', 400)
          if (colour !== undefined) await workspaces.setColour(found.id, colour)
          if (
            asked.name === undefined &&
            (Object.keys(privacy).length > 0 || description !== undefined || colour !== undefined)
          )
            return json(await viewed((await workspaces.byKey(found.key)) as Workspace, principal))
          const name = nameOf(asked)
          if (!name) return refused('A workspace needs a name of up to 255 characters.', 400)
          if (isMainName(name)) return refused(MAIN_NAME_TAKEN, 400)
          // Story 1148: a change takes no name from a workspace, and may have another's.
          const other = found.changeOnly ? undefined : await workspaces.openNamed(name)
          if (other && other.id !== found.id) return refused(nameTaken(other.name), 400)
          await workspaces.rename(found.id, name)
          await audit(principal, 'Rename', found, `Renamed "${found.name}" to "${name}"`, client)
          return json(await viewed((await workspaces.byKey(found.key)) as Workspace, principal))
        }
        return new Response(null, { status: 405 })
      }),
    ),

    // Story 730: the links that ended here, by the workspace's name, for the other end to be told.
    read(
      'linked/ended',
      guarded(async ({ principal }) => {
        const linked = options.linked?.()
        if (!linked) return undefined
        return json({
          items: (await linked.ended(principal)).map((l) => ({
            key: l.workspaceKey,
            name: l.ended?.name ?? '',
          })),
        })
      }),
    ),
    // Story 730: what a workspace is linked to and what each side lacks of the other's; with
    // `agreed=true` what the two agreed, for an end that missed an exchange. One that ended
    // says how, to whoever was in it, until the other end is told.
    read(
      ':key/link',
      guarded(async ({ request, principal, parts, workspace }) => {
        const linked = options.linked?.()
        if (!linked) return undefined
        const key = normaliseUuid(parts()[0] as string)
        const ended = (await linked.ended(principal)).find((l) => l.workspaceKey === key)
        if (ended?.ended)
          return json({
            workspace: { key, name: ended.ended.name, state: endedAs(ended.ended.how) },
            link: null,
            ended: {
              how: endedAs(ended.ended.how),
              site: ended.site,
              workspace: ended.otherKey,
              name: ended.otherName,
            },
          })
        // One no longer here at all, and not remembered, ended as a discarded one did.
        if (UUID.test(key) && !(await linked.known(key)))
          return json({ workspace: null, link: null, ended: { how: 'discarded' } })
        const w = await workspace()
        if (w instanceof Response) return w
        const link = w.found.state === 'open' ? await linked.view(w.found) : undefined
        const agreed = new URL(request.url).searchParams.get('agreed') === 'true' && w.usable
        const closed = agreed && link ? await notTakenBy(w.found, principal) : undefined
        if (closed) return closed
        return json({
          workspace: { key: w.found.key, name: w.found.name, state: stateOf(w.found) },
          link: link ?? null,
          ...(agreed && link ? { agreed: (await linked.linkOf(w.found))?.agreed } : {}),
        })
      }),
    ),
    // Story 730: this end keeps what the other answered: `{ workspace, name, site, revision,
    // agreed, toBring }`. It changes nothing the workspace holds.
    write(
      'PUT',
      ':key/link',
      'allowed',
      inOne(async ({ body }, { found, usable }) => {
        const linked = options.linked?.()
        if (!linked) return undefined
        if (!usable) return refused('Only its members change a workspace.', 403)
        if (found.state === 'merged') return refused('This workspace was published already.', 409)
        const asked = await body()
        const link = linkAsked(asked)
        const { revision, agreed, toBring } = asked
        if (!link || !Number.isInteger(revision) || Number(revision) < 1 || !isLinkedState(agreed))
          return refused('Name the workspace it is linked to, its site and what they agreed.', 400)
        try {
          await linked.record(found, {
            ...link,
            revision: Number(revision),
            agreed,
            toBring: Number.isInteger(toBring) ? Math.max(0, Number(toBring)) : 0,
          })
        } catch (error) {
          return linkRefused(error)
        }
        return json({ linked: true })
      }),
    ),
    // Story 730: linked no longer, as the other end was merged or discarded, or has been told.
    write(
      'DELETE',
      ':key/link',
      'allowed',
      guarded(async ({ principal, parts, workspace }) => {
        const linked = options.linked?.()
        if (!linked) return undefined
        const key = normaliseUuid(parts()[0] as string)
        if (!(await linked.ended(principal)).some((l) => l.workspaceKey === key)) {
          const w = await workspace()
          if (w instanceof Response) return w
          if (!w.usable) return refused('Only its members change a workspace.', 403)
        }
        // The other end asks it once this one is published too.
        await evenPublished(() => linked.remove(key))
        return new Response(null, { status: 204 })
      }),
    ),

    read(
      ':key/changes',
      inOne(async (_call, { found, answer }) => {
        const items = await workspaces.changes(found.id)
        // Story 677: the pages above each, by name, as the Changes panel says where it is.
        const above = await placesOf(
          found.id,
          items.flatMap((c) => (UUID.test(c.key) ? [c.key] : [])),
        )
        // Story 679: a page Main has changed since the workspace's copy of it began.
        const behind = await workspaces.pagesBehindMain(found.id)
        return answer({
          items: items.map((c) => ({
            ...c,
            where: above.get(c.key) ?? [],
            // Story 1121: whose draft it was, of someone who has left.
            ...(found.movedFromMain?.whose[c.key]
              ? { draftOf: found.movedFromMain.whose[c.key] }
              : {}),
            ...(c.kind === 'changed' && behind.has(c.key) ? { changedInMain: true } : {}),
          })),
        })
      }),
    ),
    // Story 734: the temporary records the person's own visits made in it, `?kind=` one kind.
    read(
      ':key/records',
      inOne(async ({ request, principal }, { found }) => {
        const kind = new URL(request.url).searchParams.get('kind')
        const all = (await scratchRecordsOf(db, found.key, principal.id)).map(listedRecord)
        // Story 733: a developer's own kinds are those the list holds.
        const known = kindsOf(all, options.shop === true)
        if (kind !== null && !known.includes(kind))
          return refused(`A kind is one of ${known.join(', ')}.`, 400)
        return json({
          total: all.length,
          kinds: kindCounts(all),
          items: kind === null ? all : all.filter((r) => r.kind === kind),
        })
      }),
    ),
    // Story 734: Clear, the person's own temporary records in it destroyed.
    write(
      'DELETE',
      ':key/records',
      'allowed',
      inOne(async ({ principal }, { found }) => {
        const { cleared, visits } = await clearScratchOf(db, found.key, principal.id)
        if (visits.length > 0) await options.onScratchCleared?.(found.key, visits)
        return json({ cleared })
      }),
    ),
    // What it holds, by the name each tree knows an item by, for the trees to mark.
    read(
      ':key/marks',
      inOne(async (_call, { found, answer, heldToAccess }) =>
        // Story 667: read by an approver or an administrator not in it, not by every editor.
        heldToAccess
          ? refused('There is no such workspace.', 404)
          : answer({
              ...(await workspaceMarks(db, found.id, {
                behindFiles: await filesBehind(found),
                readOnly: found.stagedReadOnly === true || found.state === 'merged',
              })),
              // Story 668: waiting for approval, which the item screens and the Changes view say.
              sent: found.sent === true,
              // Story 787: approved and waiting to be merged, read only as well.
              approved: Boolean(found.approvedAt),
              // Story 1138: asked to be published by someone who may not.
              requested: found.asks !== undefined,
              // Story 788: scheduled, which is what its read-only line says.
              scheduled: found.goLive !== undefined,
              // Story 667: each change's workflows and the mark standing on it, once it was sent.
              review: await requests.review(found),
            }),
      ),
    ),
    // Story 679: what one change differs from Main's by, and what both changed since it began.
    read(
      ':key/changes/diff',
      inOne(async ({ request, principal }, w) =>
        changeDiff(w.found, principal, new URL(request.url).searchParams),
      ),
    ),
    // Story 679: "Update from Main" for one item: `{ page | path, answers?, keep? }`.
    write(
      'POST',
      ':key/changes/update',
      'content',
      inOne(async ({ principal, body, client }, w) =>
        updateChange(w, principal, await body(), client),
      ),
    ),
    // Story 678: one change copied, or moved, into another workspace: `{ to, page | path, move,
    // check, confirm }`.
    write(
      'POST',
      ':key/changes/copy',
      'content',
      inOne(async ({ principal, body, client }, w) =>
        copyChange(w, principal, await body(), client),
      ),
    ),
    // Story 677: "Undo change": a page, `{ page }` by key or path, or a file, `{ path }`, put
    // back as Main has it. Story 384's `changes/{page}` does the same for a page, answering 204.
    write(
      'DELETE',
      ':key/changes/*member',
      'content',
      inOne(async ({ principal, body, client }, w, _sub, member) => {
        if (member) {
          if (!UUID.test(member)) return undefined
          const undone = await undoChange(w, principal, { page: member }, client)
          return undone.ok ? new Response(null, { status: 204 }) : undone
        }
        const asked = await body()
        const item =
          typeof asked.page === 'string' && asked.page.trim()
            ? { page: asked.page.trim() }
            : typeof asked.path === 'string' && asked.path.trim()
              ? { path: asked.path.trim() }
              : undefined
        if (!item) return refused('Name the page or the file to put back.', 400)
        return undoChange(w, principal, item, client)
      }),
    ),

    // Story 386: what a command line asks before merging.
    read(
      ':key/diff',
      inOne(async ({ request }, { found, answer }) => {
        const checks = options.checks?.()
        if (!checks) return undefined
        const query = new URL(request.url).searchParams
        const asked = query.get('against') ?? 'main'
        if (asked !== 'main' && asked !== 'base')
          return refused('A workspace is compared against main or base.', 400)
        return answer(await checks.diff(found, asked))
      }),
    ),
    read(
      ':key/conflicts',
      inOne(async (_call, { found, answer }) => {
        const checks = options.checks?.()
        if (!checks) return undefined
        return answer({ items: await checks.conflicts(found) })
      }),
    ),
    // Only reads: the checks run on what it holds.
    write(
      'POST',
      ':key/check',
      'allowed',
      inOne(async ({ body }, { found, heldToAccess, mayRead }) => {
        const checks = options.checks?.()
        if (!checks) return undefined
        const asked = await body()
        const checked = await checks.check(found, asked.all === true)
        if (!heldToAccess) return json(checked)
        // Its failures and pages not checked go with the pages left out.
        const shown = (await mayRead.hold(checked.pages)) as typeof checked.pages
        const hidden = new Set(
          checked.pages.filter((p) => !shown.includes(p)).flatMap((p) => [p.url, p.key]),
        )
        return json({
          ...checked,
          pages: shown,
          failures: checked.failures.filter((f) => !hidden.has(f.item)),
          notChecked: checked.notChecked.filter((n) => !hidden.has(n.item)),
        })
      }),
    ),
    read(
      ':key/pages',
      inOne(async ({ request }, { found, answer }) => {
        const checks = options.checks?.()
        if (!checks) return undefined
        const query = new URL(request.url).searchParams
        const pages = await checks.pages(found, query.get('all') === 'true')
        return answer({
          items: query.get('failing') === 'true' ? pages.filter((p) => !p.ok) : pages,
        })
      }),
    ),
    read(
      ':key/errors',
      inOne(async ({ request }, { found, heldToAccess, mayRead }) => {
        const checks = options.checks?.()
        if (!checks) return undefined
        const query = new URL(request.url).searchParams
        const since = query.get('since') ? new Date(query.get('since') as string) : undefined
        const items = await checks.errors(
          found,
          since && !Number.isNaN(since.getTime()) ? since : undefined,
        )
        if (!heldToAccess) return json({ items })
        const kept = []
        for (const item of items)
          if (await mayRead.path(found, item.page, options.pageAt)) kept.push(item)
        return json({ items: kept })
      }),
    ),

    // Story 376: its definition files, brought up to Main's, and a file's conflict answered.
    read(
      ':key/files',
      inOne(async ({ principal, request }, { found, heldToAccess }) => {
        const schema = options.schema?.()
        if (!schema) return undefined
        const theirs = (path: string) =>
          !heldToAccess || fileRefusals(principal, { [path]: true }).length === 0
        const held = (await new WorkspaceFileRepository(db).changes(found.id))
          .filter((c) => !isWorkflowKey(c.path))
          .filter((c) => theirs(c.path))
        // Story 723: with `listed=true`, only the paths, so the bar counts them without a merge plan.
        if (new URL(request.url).searchParams.get('listed') === 'true')
          return json({ changes: held.map((c) => ({ path: schema.shown(c.path) })) })
        const planned = await schema.plan(found.id)
        const behind = await schema.behindMain(found.id)
        return json({
          changes: held.map((c) => ({
            path: schema.shown(c.path),
            // Story 677: as the Changes panel names it, and the tree it is in.
            name: fileName(keptText(c), c.path),
            where: filePlace(c.path),
            class: c.class ?? 'none',
            added: textIfKept(c, 'base') === null,
            removed: textIfKept(c, 'now') === null,
            ...(c.lost ? { lost: true } : {}),
            // Read only as the site starts (story 377): it takes effect when merged.
            ...(c.path.startsWith('site/') ? { takesEffect: 'at publish' } : {}),
            // Story 679: Main has changed it since the workspace's copy began.
            ...(behind.has(c.path) ? { changedInMain: true } : {}),
          })),
          conflicts: planned.conflicts.filter((c) => theirs(c.path)),
          problems: [
            ...planned.problems,
            ...heldBackTold(planned.heldBack, fixesCodeIn(principal, found)),
            ...(await refusalsTold(planned, principal, found.id)),
          ],
        })
      }),
    ),
    // Story 377: a file the site reads only as it starts, carried to the merge: its text or null, or
    // with `?path=` the file itself, whether or not it is text (story 1259).
    ...(['PUT', 'DELETE'] as const).map((method) =>
      write(
        method,
        ':key/site-files',
        'content',
        inOne(async ({ request, principal, body }, { found }) => {
          const schema = options.schema?.()
          if (!schema) return undefined
          if (!mayChangeArea(principal, 'siteCode'))
            return refused('Changing the site’s own code needs "Install code on this site".', 403)
          if (options.codeFromHost?.())
            return refused(
              'This site’s code is installed elsewhere, so a workspace can’t change it.',
              409,
            )
          if (found.state === 'merged') return refused('This workspace was published already.', 409)
          const named = new URL(request.url).searchParams.get('path')
          if (method === 'DELETE' || named !== null) {
            const at = { workspace: found.id, path: named ?? '' }
            const limit = options.maxUploadBytes?.() ?? Number.POSITIVE_INFINITY
            const done =
              method === 'PUT'
                ? await putCodeFile(db, schema, request, { ...at, limit })
                : await removeCodeFile(schema, at)
            if (!done.ok) return refused(done.says, done.status)
            return json({ ...putSaid(done, method), takesEffect: 'at publish' })
          }
          const asked = await body()
          const path = typeof asked.path === 'string' ? asked.path : ''
          const text =
            typeof asked.text === 'string' ? asked.text : asked.text === null ? null : undefined
          if (text === undefined || !(await schema.carry(found.id, path, text)))
            return refused(
              'Name the package, the config, or a route, job or middleware file, with its text or null.',
              400,
            )
          return json({ path, takesEffect: 'at publish' })
        }),
      ),
    ),
    // Story 1221: `?path=images/logo.png`, put in `public/` or taken from it at the publish.
    ...(['PUT', 'DELETE'] as const).map((method) =>
      write(
        method,
        ':key/public-files',
        'content',
        inOne(async ({ request, principal }, { found, usable }) => {
          const schema = options.schema?.()
          if (!schema) return undefined
          if (!usable) return refused('Only its members change a workspace.', 403)
          if (!mayChangeArea(principal, 'code'))
            return refused('Changing public files needs "Code".', 403)
          if (found.state === 'merged') return refused('This workspace was published already.', 409)
          if (found.stagedReadOnly) return refused(takenWhole(found), 409)
          if (schema.codeLocked())
            return refused('The site’s code is locked, so this file is not changed here.', 409)
          const path = new URL(request.url).searchParams.get('path') ?? ''
          const done =
            method === 'PUT'
              ? await putPublicFile(db, schema, request, {
                  workspace: found.id,
                  path,
                  limit: options.maxUploadBytes?.() ?? Number.POSITIVE_INFINITY,
                })
              : await removePublicFile(schema, { workspace: found.id, path })
          if (!done.ok) return refused(done.says, done.status)
          return json(putSaid(done, method))
        }),
      ),
    ),
    // Story 379: a member opens the workspace's site to look at it; links let someone else look.
    write(
      'POST',
      ':key/open',
      'allowed',
      inOne(async ({ request, principal, body }, { found, adminRead, heldToAccess, mayRead }) => {
        if (!options.open) return undefined
        if (found.state === 'merged') return refused('This workspace was published already.', 409)
        const asked = await body()
        const path = asked.path === undefined || asked.path === null ? '/' : asked.path
        if (!isSitePath(path))
          return refused("Give a path on the workspace's site, such as /about.", 400)
        if (heldToAccess && !(await mayRead.path(found, path, options.pageAt)))
          return refused('There is no such page.', 404)
        const url = await options.open(found, principal, path, request, adminRead || heldToAccess)
        return url ? json({ url }) : refused('You may not open it.', 403)
      }),
    ),
    read(
      ':key/links',
      inOne(async (_call, { found }) => {
        const links = options.links?.()
        if (!links) return undefined
        return json({
          items: (await links.list(found.id)).map((l) => ({
            id: l.id,
            madeBy: l.madeBy,
            createdAt: l.createdAt.toISOString(),
            expiresAt: l.expiresAt.toISOString(),
            withdrawn: l.withdrawnAt !== null,
          })),
        })
      }),
    ),
    write(
      'POST',
      ':key/links',
      'allowed',
      inOne(async ({ request, principal, client, body }, { found }) => {
        const links = options.links?.()
        if (!links) return undefined
        if (found.state === 'merged') return refused('This workspace was published already.', 409)
        const most = links.maxDays()
        if (most <= 0) return refused('This site does not make links to a workspace.', 403)
        const asked = await body()
        const days = typeof asked.days === 'number' ? asked.days : most
        if (!(days > 0) || days > most)
          return refused(`A link lasts at most ${most} day(s) here.`, 400)
        const made = await links.make(found, principal, days, request)
        await audit(
          principal,
          'Link',
          found,
          `A link to "${found.name}" for ${days} day(s)`,
          client,
        )
        return json(made, 201)
      }),
    ),
    write(
      'DELETE',
      ':key/links/*member',
      'allowed',
      inOne(async ({ principal, client }, { found }, _sub, member) => {
        const links = options.links?.()
        if (!links || !member) return undefined
        if (!(await links.withdraw(found.id, Number(member))))
          return refused('There is no such link.', 404)
        await audit(principal, 'Unlink', found, `Withdrew a link to "${found.name}"`, client)
        return new Response(null, { status: 204 })
      }),
    ),
    // Story 377: one page as the workspace's views render it, before it has an address (379).
    read(
      ':key/render',
      inOne(async ({ request }, { found, heldToAccess, mayRead }) => {
        if (!options.render) return undefined
        const path = new URL(request.url).searchParams.get('path') ?? '/'
        // Story 662: held to the page the renderer finds at the path, however it is written.
        const rendered = await options.render(
          { id: found.id, key: found.key },
          path,
          heldToAccess ? mayRead.page : undefined,
        )
        if ((rendered as WorkspaceRendered | undefined)?.status === 'hidden')
          return refused('There is no such page.', 404)
        // Story 408: a page that fails when asked for is one of the workspace's errors;
        // story 418: by the checks' own rule, so a page with nothing to render is none.
        const verdict = pageVerdict((rendered ?? { status: 'error' }) as WorkspaceRendered)
        if (!verdict.ok) await options.checks?.().note(found, path, verdict.says)
        return json(rendered)
      }),
    ),
    // Story 458: rejected, with this site's changes behind its conflicts sent back as one.
    write(
      'POST',
      ':key/send-back',
      'allowed',
      inOne(async ({ principal, client }, { found, owner }) => {
        const transfer = options.changes?.()
        if (!transfer) return refused('Changes do not move between sites here.', 404)
        if (found.state !== 'open') return refused('This workspace was published already.', 409)
        if (!found.stagedChanges)
          return refused('It holds no staged change: there is nothing to send back.', 409)
        if (!found.stagedReadOnly)
          return refused('It was opened to work in: its conflicts are resolved here.', 409)
        if (!mayApply(principal)) return refused(APPLY_REFUSED, 403)
        if (options.mayPull && !options.mayPull(principal))
          return refused('Sending changes back takes them from this site, which needs Pull.', 403)
        if (!owner && !principal.isAdmin)
          return refused('Only its owner rejects a staged workspace.', 403)
        const closed = await notTakenBy(found, principal)
        if (closed) return closed
        const inUse = await usedElsewhere(found, principal)
        if (inUse) return refused(inUse, 409)
        const sent = await transfer.sendBack(found, principal)
        if (!sent.ok) return json({ message: sent.says, holders: sent.holders }, 409)
        // Somebody carries this file, so its public files go in it; the workspace goes only then.
        const packed = await packedWhole(sent.change, sent.media, options.schema?.()?.publicBytes)
        const files = await filesNamedBy(db, found.id)
        await workspaces.discard(found.id, principal.id)
        options.onClosed?.(found.key)
        options.onDiscardedFiles?.(files)
        await audit(
          principal,
          'Send back',
          found,
          `Rejected "${found.name}" and sent back ${sent.sent.length} change(s) as "${sent.change.name}"`,
          client,
        )
        return new Response(packed.body, {
          headers: {
            'content-type': 'application/gzip',
            'content-length': String(packed.size),
            'crombolo-sha256': packed.sha256,
            'content-disposition': `attachment; filename="change-${sent.change.key}.tgz"`,
          },
        })
      }),
    ),
    // Story 664: sent for approval, by someone working in it: `{ note, at, accept, skip }`;
    // story 665: with `check`, only asked, nothing sent; story 787: `hold` once approved.
    write(
      'POST',
      ':key/send',
      // As a merge: where content is locked, a staged change is still sent (story 593).
      'allowed',
      inOne(async ({ principal, body }, { found, usable }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        if (!usable) return refused('Only its members send a workspace for approval.', 403)
        const asked = await body()
        const at = typeof asked.at === 'string' && asked.at.trim() ? new Date(asked.at) : null
        if (at && Number.isNaN(at.getTime()))
          return refused('Give the time as an ISO date and time.', 400)
        const accept = Array.isArray(asked.accept)
          ? asked.accept.filter((a): a is string => typeof a === 'string')
          : []
        // Story 671: the workflows its sender skips, by alias, name or key.
        const skip = Array.isArray(asked.skip)
          ? asked.skip.filter((a): a is string => typeof a === 'string')
          : []
        if (found.asks) return refused(ASKED_SAID.readOnly, 409)
        const until = await untilAsked(found, principal, asked, at, { past: true })
        if (until instanceof Response) return until
        try {
          if (asked.check === true)
            return json(await requests.check(principal, found, { at, accept, skip }))
          const sent = await requests.send(principal, found, {
            ...(typeof asked.note === 'string' ? { note: asked.note } : {}),
            at,
            accept,
            skip,
            hold: asked.hold === true,
            until,
          })
          return json(sent, 201)
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 664: taken back by whoever sent it; the workspace opens again as it was.
    write(
      'POST',
      ':key/withdraw',
      'allowed',
      inOne(async ({ principal }, { found }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        try {
          if (found.asks) {
            return json(await asking.withdraw(principal, found))
          }
          return json(await requests.withdraw(principal, found))
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 1138: the groups whose rights publish all of it, as this person has them ticked.
    read(
      ':key/request-publish',
      inOne(async ({ principal }, { found }) => {
        const merging = await mergeable(found)
        if (merging instanceof Response) return merging
        try {
          return json({ groups: await asking.groupsFor(principal, found) })
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Asked for: `{ groups, note, at, until }`; with `check`, only who would be told.
    write(
      'POST',
      ':key/request-publish',
      'allowed',
      inOne(async ({ principal, body }, { found }) => {
        const merging = await mergeable(found)
        if (merging instanceof Response) return merging
        const locked = lockedMerge([found])
        if (locked) return locked
        const asked = await body()
        const at = timeAsked(asked)
        if (at instanceof Response) return at
        const until = await untilAsked(found, principal, asked, at, { asking: true })
        if (until instanceof Response) return until
        try {
          const groups = await asking.ask(principal, found, {
            ...(Array.isArray(asked.groups)
              ? { groups: asked.groups.filter((g): g is string => typeof g === 'string') }
              : {}),
            ...(typeof asked.note === 'string' ? { note: asked.note } : {}),
            at,
            until,
            check: asked.check === true,
          })
          if (asked.check === true) return json({ groups })
          return json(await viewed((await workspaces.byId(found.id)) ?? found, principal), 201)
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Sent back by someone who may publish it: `{ note }`.
    write(
      'POST',
      ':key/decline',
      'allowed',
      inOne(async ({ principal, body }, { found }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        const { note } = await body()
        try {
          await asking.sendBack(principal, found, typeof note === 'string' ? note : undefined)
          return json({ sentBack: true })
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 788: a scheduled workspace's time taken off: open as it was, or approved and waiting.
    write(
      'POST',
      ':key/unschedule',
      'allowed',
      inOne(async ({ principal }, { found }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        try {
          await goLive.unschedule(principal, found)
          return json(await viewed((await workspaces.byId(found.id)) ?? found, principal))
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 787: one approved and waiting opened to change, which takes its approvals away.
    write(
      'POST',
      ':key/reopen',
      'allowed',
      inOne(async ({ principal }, { found }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        try {
          return json(await requests.reopen(principal, found))
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 672: an administrator merges it without approval, saying why:
    // `{ reason, accept, rehearse }`; with `rehearse`, only asked.
    write(
      'POST',
      ':key/without-approval',
      'allowed',
      inOne(async ({ principal, body }, { found }) => {
        const locked = lockedMerge([found])
        if (locked) return locked
        const asked = await body()
        const accept = Array.isArray(asked.accept)
          ? asked.accept.filter((a): a is string => typeof a === 'string')
          : []
        const until = await untilAsked(found, principal, asked, null, { past: true })
        if (until instanceof Response) return until
        await workBegins()
        try {
          return json(
            await requests.mergeWithoutApproval(principal, found, {
              reason: typeof asked.reason === 'string' ? asked.reason : '',
              accept,
              rehearse: asked.rehearse === true,
              until,
            }),
          )
        } catch (error) {
          return requestRefused(error)
        }
      }),
    ),
    // Story 664: the request it waits on, if any, and its earlier ones.
    read(
      ':key/request',
      inOne(async ({ principal }, { found, heldToAccess }) =>
        heldToAccess
          ? refused('There is no such workspace.', 404)
          : json(await requests.ofWorkspace(principal, found)),
      ),
    ),
    // A staged change opened to work in.
    write(
      'POST',
      ':key/editable',
      'allowed',
      inOne(async ({ principal, client }, { found }) => {
        if (found.state !== 'open') return refused('This workspace was published already.', 409)
        if (!found.changeOnly && !found.stagedChanges)
          return refused('It is a workspace to work in already.', 409)
        if (found.stagedChanges && !mayApply(principal)) return refused(APPLY_REFUSED, 403)
        const busy = notEditable(found)
        if (busy) return refused(busy, 409)
        // Story 843: in a transaction, so never while its source replaces it, which it then has.
        const now = await db.transaction(async (tx) => {
          const held = new WorkspaceRepository(tx)
          await new WorkspaceGoLiveRepository(tx).locked(found.id)
          const one = await held.byId(found.id)
          const since = one && notEditable(one)
          if (since) return since
          if (one?.state === 'open' && (one.changeOnly || one.stagedReadOnly))
            await held.makeWorkspace(one, principal.id)
          return held.byId(found.id)
        })
        if (typeof now === 'string') return refused(now, 409)
        if (!now) return refused('There is no such workspace.', 404)
        if (found.changeOnly)
          await audit(principal, 'Open', now, `Made the change "${found.name}" a workspace`, client)
        return json(viewOf(now, principal, 0, mayApply))
      }),
    ),
    write(
      'POST',
      ':key/update',
      'content',
      inOne(async (_call, { found }) => {
        if (found.stagedReadOnly) return refused(takenWhole(found), 409)
        const schema = options.schema?.()
        if (!schema) return undefined
        if (found.state === 'merged') return refused('This workspace was published already.', 409)
        const updated = await schema.updateFromShared({ id: found.id, key: found.key })
        // Story 400: what Main's changes settled is raised again if it conflicts later.
        await workspaces.settled(found.id, {
          files: { keep: updated.conflicts.map((c) => c.path) },
        })
        return json(updated)
      }),
    ),
    write(
      'POST',
      ':key/files/*member',
      'content',
      inOne(async ({ request, body, principal }, opened, _sub, member) => {
        if (member !== 'resolve') return undefined
        const found = settling(opened.found, principal, request)
        if (found instanceof Response) return found
        const schema = options.schema?.()
        if (!schema) return undefined
        const asked = await body()
        const path = typeof asked.path === 'string' ? asked.path : ''
        const answer: { text: string } | { side: 'mine' | 'theirs' } | undefined =
          typeof asked.text === 'string'
            ? { text: asked.text }
            : asked.side === 'mine' || asked.side === 'theirs'
              ? { side: asked.side }
              : undefined
        if (!path || !answer)
          return refused('Name the file, and keep "mine", "theirs" or a text.', 400)
        // Stories 653, 654: only a file in conflict, in one place, by someone who may change it.
        const key = schema.keyFor(path)
        if (!isPlainKey(key)) return refused('That file is not in one place.', 400)
        const linked = asked.linked === true ? options.linked?.() : undefined
        const inConflict = linked
          ? await linked.fileInConflict(found, key)
          : (await schema.plan(found.id)).conflicts.some((c) => schema.keyFor(c.path) === key)
        if (!inConflict) return refused('That file has no conflict to answer.', 409)
        const own = fileRefusals(principal, { [key]: true }, !!found.stagedChanges)
        if (own.length > 0) return json({ message: own[0], refusals: own }, 403)
        if (schema.codeLocked() && CODE_FILE_AREAS.has(areaOfFile(key)))
          return refused('The site’s code is locked, so this file is not changed here.', 409)
        if ('text' in answer && /^(<{7}|={7}|>{7})/m.test(answer.text))
          return refused('The text still holds conflict markers.', 400)
        if ('text' in answer && (await schema.isBytes(found.id, key)))
          return refused(oneOrTheOther(key), 400)
        if ('text' in answer && !mayWriteText(principal, key)) return refused(ROWS_HIDDEN, 403)
        // Story 730: one with its copy on another site, rather than with Main.
        const against = typeof asked.against === 'string' ? asked.against : undefined
        try {
          if (linked) {
            const outcome = await linked.settleFile(found, key, answer, principal, against)
            return notTaken(outcome, 'That file has no conflict to answer.') ?? json({ ok: true })
          }
          await schema.resolve({ id: found.id, key: found.key }, path, answer, against)
        } catch (error) {
          if (error instanceof AnswerOutdatedError) return refused(error.message, 409)
          throw error
        }
        const still = (await schema.plan(found.id)).conflicts.map((c) => c.path)
        await workspaces.settled(found.id, { files: { keep: still } })
        return json({ ok: true })
      }),
    ),

    // A staged change goes in here as the change it is (`lockedMerge`).
    any(
      ':key/publish/*member',
      'allowed',
      inOne(async ({ request, principal, client, body }, opened, _sub, member) => {
        const { found, answer, heldToAccess, mayRead } = opened
        const merging = await mergeable(found)
        if (merging instanceof Response) return merging
        if (member) return undefined
        if (request.method === 'GET') {
          const schema = options.schema?.()
          const whole = await merging.preview(found, principal, seesAll)
          // Story 787: one approved and waiting is merged on its approvals.
          const covered = !found.approvedAt && (await coveredByWorkflow(found, undefined, whole))
          // Story 893: what someone looking round may not open is in none of what is said.
          const plan = heldToAccess ? await mayRead.plan(whole) : whole
          const planned = schema ? await schema.plan(found.id) : undefined
          const files = planned && {
            ...planned,
            items: await waitingTold(db, principal, planned, found.id),
          }
          // Story 458: in a staged workspace, the change here that last changed each item in conflict.
          const last = found.stagedChanges
            ? await options.changes?.()?.lastChanges(found)
            : undefined
          const view = planView(plan)
          const agreedTo =
            (await requests.approvalOf(found))?.accepted ?? found.goLive?.accepted ?? []
          const notes: Array<{ key: string | null; name: string; group?: string; says: string }> = [
            ...(plan.notes ?? []),
            ...(await groupNotes(plan, options.memberGroups, options.membersHeldAt?.())),
            ...(found.stagedChanges ?? []).flatMap((change) =>
              (change.openPages ?? []).map((page) => ({ ...page, says: openPageSaid(page.name) })),
            ),
            ...(found.stagedChanges ?? []).flatMap((change) => change.replaced ?? []),
            ...(found.stagedChanges ?? []).flatMap((change) =>
              foldersLeftEmpty(change).map(({ key, name }) => ({
                key,
                name,
                says: emptyFolderSaid(name),
              })),
            ),
            // Story 1076: only of what the person may see goes live.
            ...(found.stagedChanges ?? []).flatMap((change) =>
              (change.drafts ?? []).flatMap((draft) => {
                const page = plan.pages.find(
                  (p) => normaliseUuid(p.page.key) === normaliseUuid(draft.key),
                )
                return page
                  ? [{ ...draftNamed(draft), says: `"${page.name}" ${NEWER_DRAFT_BESIDE}` }]
                  : []
              }),
            ),
          ]
          // Story 462: a staged change waiting for this site to run the extension version it names.
          const waiting = found.stagedChanges ? ((await merging.waiting?.(found)) ?? []) : []
          const images = await imagesAmong(
            db,
            view.pages.filter((p) => p.kind === 'media').map((p) => p.key),
          )
          return answer({
            ...view,
            putUp: found.changeOnly && found.takesDown ? [] : putUpBy(plan),
            pages: view.pages.map((p) =>
              images.has(normaliseUuid(p.key)) ? { ...p, image: true } : p,
            ),
            ...(notes.length > 0 ? { notes } : {}),
            ...(waiting.length > 0 ? { waiting } : {}),
            ...(last
              ? {
                  conflicts: view.conflicts.map((c) => ({
                    ...c,
                    lastChange: last.pages.get(normaliseUuid(c.key)) ?? null,
                  })),
                }
              : {}),
            files: files
              ? {
                  writes: Object.keys(files.writes).map((key) => schema?.shown(key) ?? key),
                  conflicts: last
                    ? files.conflicts.map((c) => ({
                        ...c,
                        lastChange: last.files.get(c.path) ?? null,
                      }))
                    : files.conflicts,
                  problems: [
                    ...files.problems,
                    ...heldBackTold(files.heldBack, fixesCodeIn(principal, found)),
                    ...(await refusalsTold(files, principal, found.id)),
                  ],
                  class: files.change,
                  // Story 382: each item, its class, and whether it must be accepted.
                  items: files.items,
                }
              : { writes: [], conflicts: [], problems: [], class: 'none', items: [] },
            // Story 842: all of it that is accepted as it is published, in the words it is asked in.
            toAccept: lossesOf(plan, files?.items ?? []).map((loss) => ({
              ...shownLoss(loss),
              // Story 920: agreed to already, on its approval or as its time was set.
              ...(acceptedWith(loss, agreedTo) ? { accepted: true } : {}),
            })),
            mayPublish:
              (mayMerge(found, principal, mayApply) && !covered) ||
              mayMergeApproved(found, principal, mayApply),
            covered,
            refusals: [
              ...(covered ? [COVERED] : []),
              ...(found.approvedAt
                ? await requests.refusedToMerge(principal, found)
                : [
                    ...(await mergeRefusals(db, principal, plan, found, { reviewed: true })),
                    ...(files ? planRefusals(principal, files, !!found.stagedChanges) : []),
                  ]),
              // Stories 656 and 659: a page's open request; a live file a staged one replaces.
              ...((await merging.stateRefusals?.(found, plan, principal)) ?? []),
            ],
          })
        }
        if (request.method !== 'POST') return undefined
        const locked = lockedMerge([found])
        if (locked) return locked
        const asked = withTimesAsked(found, await body())
        // Story 788: with a time, scheduled or its time changed; one that is not a time is
        // refused, never published now.
        const at = timeAsked(asked)
        if (at instanceof Response) return at
        const until = await untilAsked(found, principal, asked, at)
        if (until instanceof Response) return until
        if (at) return scheduleOne(found, principal, asked, at, until)
        await workBegins()
        return found.approvedAt
          ? mergeApproved(found, principal, asked, until)
          : mergeNow(merging, [found], principal, asked, client, until)
      }),
    ),
    // Story 842: the pages one of those takes something from: `?item=<id>&skip=&take=`.
    read(
      ':key/losing',
      inOne(async ({ request, principal }, { found }) => {
        const asked = losingAsked(new URL(request.url))
        if (typeof asked === 'string') return refused(asked, 400)
        const pages = await options.merge?.().pagesOf?.(found, asked.item)
        return pages
          ? json(await losingPagesFor(db, principal, pages, asked))
          : refused('There are no pages to list for that.', 404)
      }),
    ),
    // Story 793: how a page or Library item stands in it: live, down, or made there.
    read(
      ':key/live/*page',
      inOne(async ({ principal }, { found, answer, usable }, _sub, page) => {
        if (!page || !UUID.test(page)) return undefined
        const docs = new DocumentRepository(db, { nodeState: options.nodeState }).inWorkspace(
          found.id,
        )
        const node = await new NodeRepository(db, { workspace: found.id }).byKey(page)
        const kind = node?.objectType ? KIND_OF[node.objectType] : undefined
        const stands =
          kind === 'document' || kind === 'element'
            ? await docs.ofKind(kind).workspaceLiveness(page)
            : undefined
        if (!stands || !node || !kind) return refused('The workspace has no such page.', 404)
        // A covering workflow's approval stands in for the right, as it does where it is done.
        const chain = (await chainsOf(db, [Number(node.id)])).get(Number(node.id)) ?? []
        if (!mayChangeAt(principal, kind, chain, ['read'], node.trashed))
          return refused('The workspace has no such page.', 404)
        const may = async (act: 'publish' | 'unpublish') =>
          usable &&
          found.state === 'open' &&
          !found.stagedReadOnly &&
          (mayChangeAt(principal, kind, chain, [act]) ||
            (kind === 'document' && (await workflowApproves(db, found, principal, page, act))))
        return answer({
          ...stands,
          workspace: found.name,
          may: { unpublish: await may('unpublish'), bringBack: await may('publish') },
        })
      }),
    ),
    // Story 793: open at the upgrade, which of its pages now go live with it, said once.
    any(
      ':key/now-live',
      'allowed',
      inOne(async ({ request }, { found, answer, usable }) => {
        if (request.method === 'POST') {
          if (!usable) return refused('Only its members change a workspace.', 403)
          await workspaces.saidNowLive(found.id)
          return new Response(null, { status: 204 })
        }
        if (request.method !== 'GET') return undefined
        const merging = options.merge?.()
        const pages =
          merging && found.state === 'open' && found.nowLive && !found.nowLive.said
            ? nowLivePages(found, await merging.preview(found))
            : []
        return answer({ pages })
      }),
    ),
    any(
      ':key/conflicts/*member',
      'content',
      inOne(async ({ request, principal, body }, opened, _sub, member) => {
        const { answer } = opened
        const found = member ? opened.found : settling(opened.found, principal, request)
        if (found instanceof Response) return found
        const merging = await mergeable(found)
        if (merging instanceof Response) return merging
        if (member || request.method !== 'POST') return undefined
        const asked = await body()
        const page = typeof asked.page === 'string' ? asked.page : ''
        const answers: Record<string, 'mine' | 'theirs'> = {}
        if (asked.answers && typeof asked.answers === 'object')
          for (const [field, side] of Object.entries(asked.answers as Record<string, unknown>))
            if (side === 'mine' || side === 'theirs') answers[field] = side
        // Story 730: one with its copy on another site, rather than with Main.
        if (asked.linked === true) {
          const apart = ((await merging.preview(found, principal, seesAll)).linked ?? []).filter(
            (c) => c.kind === 'page' && sameKey(c.key, page) && c.field && answers[c.field],
          )
          for (const c of apart) {
            const kind =
              KIND_OF[
                (await new NodeRepository(db, { workspace: found.id }).byKey(page))?.objectType ??
                  ''
              ]
            const own =
              kind &&
              (await settleRefused(found, principal, { kind, key: page, name: c.name }, [
                { field: c.field as string, mine: c.mine, theirs: c.theirs },
              ]))
            if (own) return own
          }
          let outcome: StageOutcome | undefined
          try {
            outcome = UUID.test(page)
              ? await options
                  .linked?.()
                  ?.settlePage(found, page, answers, principal, againstOf(asked.against))
              : undefined
          } catch (error) {
            if (error instanceof AnswerOutdatedError) return refused(error.message, 409)
            throw error
          }
          return (
            notTaken(outcome, 'That page has no conflict to answer.') ??
            answer(planView(await merging.preview(opened.found, principal, seesAll)))
          )
        }
        const item = UUID.test(page) ? await changedItem(found, principal, { page }) : undefined
        if (item instanceof Response) return item
        if (item && isUpdatedPage(item)) {
          const { merge } = await pageAgainstMain(found, item)
          const settled = (merge?.fields ?? []).filter((f) => answers[f.field])
          const own = await settleRefused(
            found,
            principal,
            { kind: item.kind, key: item.page, name: item.name },
            settled,
          )
          if (own) return own
        }
        const docs = new DocumentRepository(db, { nodeState: options.nodeState }).inWorkspace(
          found.id,
        )
        try {
          const against = againstOf(asked.against)
          if (!UUID.test(page) || !(await docs.rebaseWorkspacePage(page, answers, against)))
            return refused('The workspace has not changed that page.', 404)
        } catch (error) {
          if (error instanceof WorkspaceRefusedError || error instanceof AnswerOutdatedError)
            return refused(error.message, 409)
          throw error
        }
        const plan = await merging.preview(opened.found, principal, seesAll)
        if (!plan.conflicts.some((c) => sameKey(c.key, page)))
          await workspaces.settled(found.id, { key: page })
        return answer(planView(plan))
      }),
    ),
    // Story 606: how many pages go with one made here when it is deleted; null for any other.
    any(
      ':key/beneath/*member',
      'content',
      inOne(async ({ request }, { found }, _sub, member) => {
        if (!member || !UUID.test(member) || request.method !== 'GET') return undefined
        const docs = new DocumentRepository(db, { nodeState: options.nodeState })
        return json({ pages: await docs.inWorkspace(found.id).madeBeneath(member) })
      }),
    ),
    any(
      ':key/pending/*member',
      'content',
      inOne(async ({ request, principal, client }, { found }, _sub, member) => {
        const merging = await mergeable(found)
        if (merging instanceof Response) return merging
        if (!member || request.method !== 'DELETE') return undefined
        const id = Number(member)
        if (!Number.isInteger(id)) return refused('There is nothing here.', 404)
        const dropped = await dropPart(found, principal, id)
        if (dropped instanceof Response) return dropped
        await audit(principal, 'Undo', found, `Undid the changes to "${dropped.name}"`, client)
        return new Response(null, { status: 204 })
      }),
    ),

    // Who is in it (story 386), for anyone in it; shared by its owner.
    any(
      ':key/members/*member',
      'allowed',
      inOne(async ({ request, principal, client, body }, { found, owner }, _sub, member) => {
        if (!member && request.method === 'GET') {
          const people = await new UserRepository(db).byKeys([found.ownerKey, ...found.memberKeys])
          const groups = await new UserGroupRepository(db).byKeys(found.groupKeys)
          return json({
            items: people.map((u) => ({
              key: normaliseUuid(u.key),
              name: u.name,
              email: u.email,
              owner: normaliseUuid(u.key) === found.ownerKey,
            })),
            groups: found.groupKeys.flatMap((key) => {
              const group = groups.find((g) => normaliseUuid(g.key) === key)
              return group ? [{ key, name: group.name }] : []
            }),
          })
        }
        if (found.changeOnly) return refused(NOT_A_WORKSPACE, 409)
        if (!owner) return refused('Only its owner shares a workspace.', 403)
        if (!member && request.method === 'POST') {
          const asked = await body()
          // By their key, or (story 386, from the command line) by their email.
          const email = typeof asked.email === 'string' ? asked.email.trim().toLowerCase() : ''
          const byEmail = email
            ? await db.q
                .selectFrom('user_account')
                .select('key')
                .where('email', '=', email)
                .executeTakeFirst()
            : undefined
          const userKey = byEmail
            ? String(byEmail.key)
            : typeof asked.userKey === 'string'
              ? asked.userKey
              : ''
          if (email && !byEmail) return refused(`Nobody here has the email ${email}.`, 404)
          if (!UUID.test(userKey)) return refused('Name the person by their key or email.', 400)
          const known = await db.q
            .selectFrom('user_account')
            .select('key')
            .where('key', '=', normaliseUuid(userKey))
            .execute()
          if (known.length === 0) return refused('There is no such person.', 404)
          if (normaliseUuid(userKey) === found.ownerKey)
            return refused('Its owner is in it already.', 400)
          if (await workspaces.addMember(found.id, userKey))
            await audit(principal, 'Share', found, `Shared with ${normaliseUuid(userKey)}`, client)
          return json(await viewed((await workspaces.byKey(found.key)) as Workspace, principal))
        }
        if (member && request.method === 'DELETE') {
          if (!(await workspaces.removeMember(found.id, member)))
            return refused('They are not a member.', 404)
          await audit(
            principal,
            'Unshare',
            found,
            `No longer shared with ${normaliseUuid(member)}`,
            client,
          )
          return new Response(null, { status: 204 })
        }
        return undefined
      }),
    ),
    // Story 451: shared with a user group, and everyone in it, now or later.
    any(
      ':key/groups/*member',
      'allowed',
      inOne(async ({ request, principal, client, body }, { found, owner }, _sub, member) => {
        if (found.changeOnly) return refused(NOT_A_WORKSPACE, 409)
        if (!owner) return refused('Only its owner shares a workspace.', 403)
        if (!member && request.method === 'POST') {
          const asked = await body()
          const groupKey = typeof asked.groupKey === 'string' ? asked.groupKey : ''
          if (!UUID.test(groupKey)) return refused('Name the group by its key.', 400)
          const group = await new UserGroupRepository(db).byKey(normaliseUuid(groupKey))
          if (!group) return refused('There is no such group.', 404)
          if (await workspaces.addGroup(found.id, groupKey))
            await audit(
              principal,
              'Share',
              found,
              `Shared with the group "${group.name}" (${normaliseUuid(groupKey)})`,
              client,
            )
          return json(await viewed((await workspaces.byKey(found.key)) as Workspace, principal))
        }
        if (member && request.method === 'DELETE') {
          if (!UUID.test(member) || !(await workspaces.removeGroup(found.id, member)))
            return refused('It is not shared with that group.', 404)
          const group = await new UserGroupRepository(db).byKey(normaliseUuid(member))
          await audit(
            principal,
            'Unshare',
            found,
            `No longer shared with the group ${group ? `"${group.name}" ` : ''}(${normaliseUuid(member)})`,
            client,
          )
          return new Response(null, { status: 204 })
        }
        return new Response(null, { status: 405 })
      }),
    ),
  ])

  const refusalFor = (principal: Principal): Response | undefined =>
    hasSection(principal, 'site')
      ? undefined
      : refused('Workspaces are for people who look after content.', 403)

  const releaseRoutes = createReleaseRoutes({
    releases,
    refusal: refusalFor,
    requestRefused,
    publishedAs,
    timeAsked,
    answersAsked,
    ...(options.gate ? { gate: options.gate } : {}),
  })

  return {
    routes,
    /** Story 664: workspaces sent for approval, for the approval routes to decide. */
    requests,
    /** Story 788: the scheduled workspaces, published at their time by the server's timer. */
    goLive,
    looksRound,
    seesAll,
    /** Story 1138: the workspaces asked to be published, for the Inbox. */
    asking,
    /** Story 1148: whether someone not in a change with no workspace may do all it does. */
    passedOver: (one: Workspace): Promise<string[]> => untils.passedOver(one),
    mayAct: async (principal: Principal, one: Workspace): Promise<boolean> =>
      (await acting(one, principal)).actsFor !== undefined,
    /**
     * Story 1148: `work` done as one change with no workspace, by the one way they are made; in a
     * transaction where `within` gives one. It is published, scheduled or sent as any other after.
     */
    inOneStep: oneStep,
    /** Story 790: the workspaces that go live together, and their routes. */
    releases,
    releaseRoutes: {
      handle: async (request: Request, principal: Principal, rest: string) =>
        shownTo(principal, await releaseRoutes.handle(request, principal, rest)),
    },

    /**
     * Story 785: one publishing action in one request (`publishing.ts`), at
     * `<plugin>/api/publishing/{action}` and the remote protocol's `publishing/{action}`.
     */
    async publishing(
      request: Request,
      principal: Principal,
      action: string,
      client: Client,
    ): Promise<Response> {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
      if (action !== 'workspace' && options.locked?.()) return lockedRefusal(options.editedAt?.())
      return shownTo(
        principal,
        await publishingFor(client).handle(
          principal,
          action,
          body,
          workspaceHeaderOf(request) ?? null,
        ),
      )
    },

    async handle(
      request: Request,
      principal: Principal,
      rest: string,
      client: Client,
    ): Promise<Response> {
      const refusal = refusalFor(principal)
      let parts: string[] | undefined
      let workspace: Promise<Opened | Response> | undefined
      const call: Call = {
        request,
        principal,
        client,
        refusal,
        parts: () => {
          parts ??= rest.split('/').filter(Boolean).map(decodeURIComponent)
          return parts
        },
        workspace: () => {
          workspace ??= workspaceOf(request, principal, call.parts())
          return workspace
        },
        body: async () =>
          ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>,
      }
      const answer = await routes.handle(request, rest, call, options.gate)
      if (answer) return shownTo(principal, answer)
      if (refusal) return refusal
      if (call.parts().length === 0) return new Response(null, { status: 405 })
      const w = await call.workspace()
      return w instanceof Response ? w : refused('There is nothing here.', 404)
    },
  }
}

/** Story 451: every enabled back-office user and every user group, by name, to share with. */
async function shareOptions(db: Db): Promise<{
  users: Array<{ key: string; name: string; email: string }>
  groups: Array<{ key: string; name: string }>
}> {
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  const users = (await new UserRepository(db).all())
    .filter((u) => u.kind === 'Default' && u.isApproved)
    .map((u) => ({ key: normaliseUuid(u.key), name: u.name, email: u.email }))
    .sort(byName)
  // Administrators see every workspace already: sharing with them would change nothing.
  const groups = (await new UserGroupRepository(db).all())
    .filter((g) => g.alias !== ADMIN_GROUP_ALIAS)
    .map((g) => ({ key: normaliseUuid(g.key), name: g.name }))
    .sort(byName)
  return { users, groups }
}
