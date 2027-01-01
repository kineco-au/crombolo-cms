/**
 * Every document and media write, whoever starts it (stories 165 and 170): the
 * operations with their approvals and redirect tracking. Built once per node
 * and shared by the Management API, the jobs and the command line, so a worker
 * (story 223) publishes a schedule exactly as an editor's node does.
 */

import type { Principal } from '@crombolo/api-management/domain'
import {
  type ActorOrigin,
  actorUserKey,
  blockersTold,
  type CoveredBy,
  coveredWords,
  createDocumentOperations,
  createElementOperations,
  createMediaOperations,
  createWorkspaceOperations,
  type DeleteFolderAsChange,
  type DocumentOperations,
  type DocumentOperationsOptions,
  type ElementOperations,
  type EventSink,
  findingsFor,
  findingsTold,
  folderUsesTold,
  type ItemCheck,
  type LossCounts,
  type MediaEventSink,
  type MediaOperations,
  type MergeFinding,
  type MergePlan,
  MISPLACED_PAGES,
  mayOpenPage,
  mayOpenParent,
  movesTold,
  notesTold,
  type ProtectedAction,
  personOpens,
  previewWorkspaceMerge,
  type RestoreAsChange,
  runWorkspaceMerge,
  SILENT,
  systemActor,
  userActor,
  type WorkspaceFileMerging,
  type WorkspaceMergeOutcome,
  workspaceAuditSink,
} from '@crombolo/content'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  appendCacheInstruction,
  ChangeRepository,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  Locks,
  latestCheckpoint,
  NodeRepository,
  type NodeSchemaState,
  type PutUp,
  ReadAhead,
  RedirectRepository,
  readWorkflows,
  type ScheduledAnswer,
  SETTINGS_EXTENSIONS_PREFIX,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  type WorkspaceUntil,
  WorkspaceUntilRepository,
} from '@crombolo/data'
import type { PublishedCache } from '@crombolo/render'
import { convertValue } from '@crombolo/schema'
import { createElementPort } from './adapters/elements.ts'
import { noteChange } from './answer-wait.ts'
import { type Approvals, approvalsGate, createApprovals, describeTime } from './approvals.ts'
import { fixesCodeIn, heldBackTold } from './broken-before.ts'
import { askedOnce } from './change-undo-below.ts'
import { codeNotTaken } from './code-taken.ts'
import { type CromboloConfig, contentLocked } from './config.ts'
import {
  createElementEventSink,
  createMediaEventSink,
  workspaceElementEventSink,
} from './content-events.ts'
import type { ContentNotifier } from './content-notifications.ts'
import { createDeletingFolder } from './delete-folder.ts'
import { deletedMedia } from './deleted-media.ts'
import { writeDomainsFor } from './domains.ts'
import { type EmailPort, emailReady } from './email.ts'
import {
  createExtensionRootCheck,
  protectedPageReason,
  sweepExtensionTypes,
} from './extension-root.ts'
import {
  type ExtensionSettingsPublished,
  settingsSaid,
  settingsWritten,
} from './extension-settings-tried.ts'
import { installedExtensions, upgradedSince, waitingIn } from './extension-versions.ts'
import { createFileIntake, TemporaryFileMissingError } from './file-intake.ts'
import { createFileItemCheck, type FileWinners } from './file-items.ts'
import { FileMergeRefused, TypeInUseRefused } from './file-merge-refused.ts'
import { kindGate } from './kinds-in-main.ts'
import { letGo } from './let-go.ts'
import { logger } from './logging.ts'
import { publishHands } from './main-files.ts'
import type { MediaFileStore } from './media-files.ts'
import { readableIds, typeKeptTold } from './openable.ts'
import { createPackageTrials, type PackageTrials, type TriedPackages } from './package-trials.ts'
import { createPageComments, type PageComments } from './page-comments.ts'
import type { ReadyPublicFiles } from './public-ready.ts'
import { PUBLISHED_NOT_FINISHED } from './publish-journal.ts'
import { codeWaits, publishedCode } from './published-code.ts'
import { toldOfPublish } from './published-needs.ts'
import { createRedirectTracker, NO_REDIRECT_TRACKING, type RedirectTracker } from './redirects.ts'
import { createRestoring } from './restore-one.ts'
import { filesInTheWay, watchScheduled } from './scheduled-in-main.ts'
import { mediaToldSince } from './schema.ts'
import { bundlesOf, importPublishedAs } from './site-files.ts'
import { packagesSaid } from './site-packages.ts'
import {
  noteToPutLive,
  putHeldFilesLive,
  stagedKeys,
  stagedMediaRefusals,
  sweepStaged,
} from './staged-media.ts'
import {
  createTranslations,
  type TranslationServiceOptions,
  type Translations,
} from './translation.ts'
import { askOfBinned, putBackInBin, undoneFiles } from './undo-bin.ts'
import type { WebhookService } from './webhooks.ts'
import { countsOf, LOSS_MARK, lossesOf, lossKey, type WeighedLoss } from './workspace-acceptance.ts'
import { type ConflictWatch, createConflictWatch } from './workspace-conflicts.ts'
import {
  deletedPages,
  type LosingPages,
  losingPages,
  PAGE_DELETED,
} from './workspace-loss-pages.ts'
import {
  coveredInMain,
  onlyFromWorkspace,
  workflowApproves,
  workspaceCoverage,
} from './workspace-requests.ts'
import { createWorkspaceSchema, type FileMergePlan } from './workspace-schema.ts'
import { mayOpenWithin } from './workspaces.ts'

/** Story 669: a covering workflow's refusal, in words. */
const coveredWordsOf = (by: CoveredBy | undefined) => (by ? coveredWords(by) : undefined)

export interface UnopenedOperations {
  documents: DocumentOperations
  media: MediaOperations
  library: ElementOperations
}

/** Story 1019: what a dry run asks: each write is made and undone, refused as the write is. */
export type TriedOperations = Pick<UnopenedOperations, 'documents' | 'library'>

export interface NodeOperations {
  valueIntake: ReturnType<typeof createFileIntake>
  tracker: RedirectTracker
  approvals: Approvals
  documents: DocumentOperations
  /**
   * The document operations in a workspace (story 375). With `toAsk` (story 1211), a page may be
   * taken down or put up there by whoever may change it, for a change someone else publishes.
   */
  documentsIn(workspace: Workspace, toAsk?: boolean): DocumentOperations
  /** Story 726: Main's document operations that check a write and make none. */
  checks: DocumentOperations
  /** Story 726: a workspace's, that check a write and make none. */
  checksIn(workspace: Workspace): DocumentOperations
  /** Its media and Library operations (story 390). */
  mediaIn(workspace: Workspace): MediaOperations
  elementsIn(workspace: Workspace): ElementOperations
  /** Story 831: a workspace's before it is opened, which check a write and make none. */
  unopened(name: string): UnopenedOperations
  /** Story 1019: a dry run's, in Main or a workspace. */
  tried(workspace?: Workspace): TriedOperations
  media: MediaOperations
  /** Every Library write (story 361). */
  elements: ElementOperations
  /** Story 1151: restores something in Main by a change of its own, or makes one that waits. */
  restoring: RestoreAsChange
  /** Merging a workspace into Main (story 380). */
  merge: WorkspaceMerging
  /** Comments on pages (story 583). */
  comments: PageComments
  /** Pages sent for translation (story 585). */
  translations: Translations
  /** Story 400: what tells the open workspaces Main has come into conflict with them. */
  conflicts: ConflictWatch
  /** Story 450: tells a File's save what answers above Files, once the server knows. */
  fileWinners(winners: () => FileWinners | undefined): void
}

export type PublishMade = Extract<WorkspaceMergeOutcome, { ok: true }>

const warned = (outcome: PublishMade, more: readonly string[]): PublishMade =>
  more.length > 0 ? { ...outcome, warnings: [...(outcome.warnings ?? []), ...more] } : outcome

/** A workspace's merge: what it would do, and doing it, as the person merging. */
/** Whether somebody is given the values of all a workspace holds, whatever they may open. */
export type SeesAll = (who: Principal, workspace: Workspace) => Promise<boolean>

export interface WorkspaceMerging {
  preview(workspace: Workspace, principal?: Principal, seesAll?: SeesAll): Promise<MergePlan>
  /** Story 842: what publishing it asks to be accepted. */
  losses?(workspace: Workspace): Promise<WeighedLoss[]>
  /** Story 842: the pages of one of those, by its id; undefined for one that names none. */
  pagesOf?(workspace: Workspace, id: string): Promise<LosingPages | undefined>
  /** Story 462: why a staged workspace waits: the extension versions its changes name, not run here. */
  waiting?(workspace: Workspace): Promise<string[]>
  /** One workspace, or several as one. */
  run(
    workspaces: Workspace | readonly Workspace[],
    principal: Principal,
    options: {
      userId?: number
      accepted?: readonly string[]
      rehearse?: boolean
      /** Story 383: the identity its change takes, and the changes from other sites it applies. */
      changeKey?: string
      appliedChanges?: ReadonlyArray<{ key: string; name: string | null; linked?: true }>
      /**
       * Story 664: the workspace's request was approved, so what it publishes and takes down
       * is not asked about again.
       */
      approved?: boolean
      /** Story 787: asked in the merge's transaction: why it may not go ahead, if it may not. */
      still?: (tx: Db) => Promise<string | undefined>
      /** Story 788: the last thing on the merge's transaction, once the change it made is known. */
      closing?: (tx: Db, change: { id: string; key: string }) => Promise<void>
      /** Story 788: made at the time it was scheduled for. */
      scheduledFor?: Date
      /** Story 789: what each settled with others scheduled, by its id; as it holds them by default. */
      answers?: ReadonlyMap<number, readonly ScheduledAnswer[]>
      /** Story 1117: when what it puts up comes down again, null for never; as it holds it by default. */
      until?: WorkspaceUntil | null
      /** Story 790: the release these are published as. */
      release?: { id: number; name: string }
      /** Story 1151: where it was asked from, for its events. */
      origin?: Partial<ActorOrigin>
      /** Story 920: who is told why it is refused, `principal` by default; null where more than one reads it. */
      told?: Principal | null
      seesAll?: SeesAll
      /** Story 1220: what follows it at once, before its packages are installed, which can take minutes. */
      made?: (outcome: PublishMade) => Promise<void>
    },
  ): Promise<WorkspaceMergeOutcome>
  /** Story 1220: the packages these change, tried before they are published. */
  packages?: PackageTrials
  /** Story 788: what follows a merge's commit, for one whose server stopped before it. */
  settle?(workspace: Workspace): Promise<void>
  /**
   * Story 1000: does what follows something published or undone. What can't be done is logged and
   * tried again by `finish`, and answers false.
   */
  follow?(name: string, work: () => Promise<void>): Promise<boolean>
  /** Tries again what `follow` couldn't do. */
  finish?(): Promise<void>
  /** Story 1117: takes these down in a workspace, on the transaction it is made in, as whoever this is. */
  takeDown(
    tx: Db,
    workspace: Workspace,
    pages: readonly PutUp[],
    by: { id: string; name: string },
  ): Promise<void>
  /**
   * What stands in the way of a merge by this person as things are, asked again as it runs:
   * a live media file a staged change's own would replace that they may not change (story 659).
   */
  stateRefusals?(
    workspace: Workspace | readonly Workspace[],
    plan: MergePlan,
    principal: Principal,
  ): Promise<string[]>
}

export interface NodeOperationsOptions {
  db: Db
  config: CromboloConfig
  /**
   * Test only, until story 1123: whether Main is written directly now, as before story 1119.
   * Nothing a site sets gives it.
   */
  mainWritten?: () => boolean
  /** Story 845: whoever calls has asked what covers media in Main, once for everything it writes. */
  mediaAsked?: boolean
  /** Absent only in tests of the API's contract: nothing is cached, so nothing is tracked. */
  cache?: PublishedCache
  nodeState?: NodeSchemaState
  nodeId?: string
  /** Who a redirect's cache instruction says it is from; the node, unless said otherwise. */
  instructedBy?: string
  mediaFiles: MediaFileStore
  /** How extensions start with the settings a publish writes; absent where no server runs. */
  extensionSettings?: ExtensionSettingsPublished
  /** Story 943: media deleted for good is recorded, where nothing else is. */
  deletionsRecorded?: 'deletions'
  email?: EmailPort
  notifier?: ContentNotifier
  /** Where document operations announce what they did; nothing hears them when absent. */
  contentEvents?: EventSink
  /** Whether what a person deletes from the Library in Main is a change of theirs (story 930). */
  changes?: boolean
  webhooks?: WebhookService
  nudgeEvents?: () => void
  backOfficeUrl?: string
  /** Where a large media branch's write is queued (story 246); made in the request when absent. */
  background?: (queuedBy: string) => { enqueue(name: string, payload: unknown): Promise<string> }
  /** Takes this server's views as they are on disk now, and answers their hash (story 609). */
  takeViews?: () => Promise<string | undefined>
  /** Lists this server's public files again. */
  publicChanged?: () => void
  /** Told once settings were published, for what this server keeps of them. */
  settingsPublished?: () => void
  /** The server stops: packages being tried before a publish are given up. */
  stopping?: AbortSignal
  /** The site's translation service (story 600), bounded, and where its tries are queued. */
  translationService?: TranslationServiceOptions
}

/**
 * What accepted every page with open comments in a merge (story 583). A merge closes them now
 * (story 675), so it is taken and ignored until 1.0 (story 619).
 */
export const OPEN_COMMENTS = 'open-comments'

/**
 * Story 598: whether a page's workflow was passed where its change was made: each change merged
 * took effect there and is unopened here, and a workflow there covers the page.
 */
const decidedElsewhere = (
  workspaces: readonly Workspace[],
  key: string,
  action: 'publish' | 'unpublish',
): boolean =>
  workspaces.every(
    (w) => w.stagedAsCame && !!w.stagedChanges?.length && w.stagedChanges.every((c) => c.covered),
  ) &&
  workspaces.some((w) =>
    w.stagedChanges?.some((c) => c.covered?.[action].includes(normaliseUuid(key))),
  )

export function createNodeOperations(options: NodeOperationsOptions): NodeOperations {
  const { db, cache } = options
  const repository = {
    nodeState: options.nodeState,
    nodeId: options.nodeId,
    valueIntake: createFileIntake(db, options.mediaFiles),
  }
  const refusalReason = (error: unknown) =>
    error instanceof TemporaryFileMissingError ? error.message : undefined
  let winners: () => FileWinners | undefined = () => undefined
  const fileItemCheck = createFileItemCheck({
    db,
    cache,
    mediaFiles: options.mediaFiles,
    winners: () => winners(),
  })
  // Story 459: an extension's root keeps the segment its path gives it.
  const rootCheck = createExtensionRootCheck(db)
  const checkItem = async (item: ItemCheck) => (await rootCheck(item)) ?? fileItemCheck(item)
  const protectedPage = (keys: readonly string[], action: ProtectedAction) =>
    protectedPageReason(db, keys, action)
  // Story 400: each write to Main asks the open workspaces holding its item how they merge now.
  const conflicts = createConflictWatch({ repository, files: () => workspaceSchema })
  const watched = <S extends { record(tx: Db, event: never, actor: never): Promise<void> }>(
    sink: S,
  ): S =>
    ({
      ...sink,
      async record(tx: Db, event: never, actor: never) {
        await sink.record(tx, event, actor)
        const key = (event as { key?: unknown }).key
        if (typeof key === 'string')
          await conflicts.itemWritten(tx, key, actorUserKey(actor) ?? null)
      },
    }) as S
  // Story 459: a page deleted for good may be the last of a removed extension's type.
  let sweeping = false
  let sweepAgain = false
  const sweepTypes = () => {
    if (sweeping) {
      sweepAgain = true
      return
    }
    sweeping = true
    void (async () => {
      do {
        sweepAgain = false
        await sweepExtensionTypes(db, options.config).catch(() => [])
      } while (sweepAgain)
      sweeping = false
    })()
  }
  const told = options.contentEvents ?? SILENT
  const watchedEvents = watched(told)
  const contentEvents: EventSink = {
    ...watchedEvents,
    async recordAll(tx, events, actor, merging) {
      if (told.recordAll) await told.recordAll(tx, events, actor, merging)
      else for (const { event } of events) await told.record(tx, event, actor)
      await conflicts.itemsWritten(
        tx,
        events.flatMap(({ event }) => ('key' in event && event.key ? [event.key] : [])),
        actorUserKey(actor) ?? null,
        merging,
      )
    },
    afterCommit(event, actor, kind) {
      watchedEvents.afterCommit?.(event, actor, kind)
      if (event.type === 'binEmptied' || event.type === 'deleted') sweepTypes()
    },
  }
  const tracker = cache
    ? createRedirectTracker({
        db,
        cache,
        redirects: new RedirectRepository(db),
        enabled: options.config.trackRedirects,
        instruct: () =>
          appendCacheInstruction(db, {
            kind: 'content',
            payload: { redirects: true },
            by: options.instructedBy ?? options.nodeId,
          }),
      })
    : NO_REDIRECT_TRACKING
  const approvals = createApprovals({
    db,
    email: options.email,
    backOfficeUrl: options.backOfficeUrl,
  })
  const documentOptions: DocumentOperationsOptions = {
    db,
    repository,
    events: contentEvents,
    approvals: approvalsGate(approvals),
    redirects: tracker,
    onChange: (change) => {
      cache?.invalidate()
      noteChange(change?.addressesKept === true)
    },
    afterDomains: (node, assignment) =>
      writeDomainsFor(db, options.config.siteDir, node, assignment),
    refusalReason,
    checkItem,
    protectedPage,
    coveredBy: async (writes, siteCode) => {
      if (options.mainWritten?.()) return undefined
      return siteCode ? coveredInMain(db, writes) : onlyFromWorkspace(db, writes)
    },
  }
  // Story 1151: what restores something in Main makes a change of its own.
  const restoring: RestoreAsChange = (actor, asked, run) => restoreOne(actor, asked, run)
  // Story 1273: and what deletes a Library folder with items in it.
  const deletingFolder: DeleteFolderAsChange = (...asked) => deleteFolder(...asked)
  const documents = createDocumentOperations({ ...documentOptions, restoring })
  // Story 726: a scratch write is checked as the real one is, and nothing written.
  const checks = createDocumentOperations({
    ...documentOptions,
    onChange: undefined,
    checkOnly: true,
  })
  /** Media and the Library are written in a workspace, as pages are. */
  const kindGated = (kind: 'media' | 'library') => {
    if (kind === 'media' && options.mediaAsked) return {}
    const gate = kindGate(db, kind, {
      on: () => options.config.publishWithoutApproval !== false,
      tell: { email: options.email, backOfficeUrl: options.backOfficeUrl },
    })
    return {
      coveredKind: async (...asked: Parameters<typeof gate>) =>
        options.mainWritten?.() ? undefined : gate(...asked),
    }
  }
  const deleted = deletedMedia(db, options.mediaFiles, options.config.deletedMediaDays)
  const media = createMediaOperations({
    db,
    repository,
    events: watched(
      createMediaEventSink({
        webhooks: options.webhooks,
        nudge: options.nudgeEvents,
        changes: options.changes ?? options.deletionsRecorded,
      }),
    ),
    files: deleted,
    // Only the items it touched: a media change leaves the pages alone (story 197).
    onChange: (change) => cache?.media?.apply(change),
    refusalReason,
    background: options.background,
    restoring,
    ...kindGated('media'),
  })
  const elements = createElementOperations({
    db,
    store: (tx) =>
      createElementPort(tx, {
        nodeState: options.nodeState,
        nodeId: options.nodeId,
        instructedBy: options.instructedBy,
        valueIntake: repository.valueIntake,
      }),
    events: watched(
      createElementEventSink({
        webhooks: options.webhooks,
        nudge: options.nudgeEvents,
        changes: options.changes,
      }),
    ),
    onChange: () => cache?.invalidate(),
    restoring,
    deletingFolder,
    ...kindGated('library'),
  })
  const tried = (workspace?: Workspace): TriedOperations => {
    if (workspace)
      return {
        documents: documentsIn(workspace, 'undone'),
        library: elementsIn(workspace, true),
      }
    const { coveredKind } = kindGated('library')
    return {
      documents: createDocumentOperations({
        ...documentOptions,
        onChange: undefined,
        checkOnly: 'undone',
      }),
      library: createElementOperations({
        db,
        checkOnly: true,
        deletingFolder,
        store: (tx) =>
          createElementPort(tx, {
            nodeState: options.nodeState,
            nodeId: options.nodeId,
            instructedBy: options.instructedBy,
            valueIntake: repository.valueIntake,
          }),
        events: { record: async () => {} },
        // Nobody is told of what was only tried.
        ...(coveredKind
          ? {
              coveredKind: async (actor, write) => {
                const answer = await coveredKind(actor, write)
                return answer && 'refusal' in answer ? answer : undefined
              },
            }
          : {}),
      }),
    }
  }
  /** A workspace's media and Library (story 390): audited, announced nowhere else. */
  const mediaIn = (workspace: Workspace): MediaOperations =>
    createMediaOperations({
      db,
      repository: { ...repository, workspace: workspace.id },
      // An earlier version is deleted in Main alone.
      events: workspaceAuditSink(workspace, 'media') as MediaEventSink,
      files: options.mediaFiles,
      refusalReason,
    })
  /** It holds nothing yet, so the Library's is checked on Main's rows, and undone. */
  const unopened = (name: string): UnopenedOperations => {
    const workspace = { id: 0, name } as Workspace
    return {
      documents: checksIn(workspace),
      media: mediaIn(workspace),
      library: createElementOperations({
        db,
        inWorkspace: true,
        checkOnly: true,
        store: (tx) =>
          createElementPort(tx, {
            nodeState: options.nodeState,
            nodeId: options.nodeId,
            valueIntake: repository.valueIntake,
          }),
        events: workspaceElementEventSink(workspace),
      }),
    }
  }
  const elementsIn = (workspace: Workspace, checkOnly = false): ElementOperations =>
    createElementOperations({
      db,
      inWorkspace: true,
      ...(checkOnly ? { checkOnly } : {}),
      workspace: workspace.id,
      store: (tx) =>
        createElementPort(tx, {
          nodeState: options.nodeState,
          nodeId: options.nodeId,
          valueIntake: repository.valueIntake,
          workspace: workspace.id,
        }),
      events: workspaceElementEventSink(workspace),
    })
  /** The document operations in a workspace (story 375): its pages, audited, announced nowhere else. */
  const documentsIn = (
    workspace: Workspace,
    checkOnly: DocumentOperationsOptions['checkOnly'] = false,
    toAsk = false,
  ): DocumentOperations =>
    createWorkspaceOperations(
      {
        db,
        repository,
        refusalReason,
        checkItem,
        protectedPage,
        approvedHere: async (principal, key, act) =>
          toAsk || (await workflowApproves(db, workspace, principal, key, act)),
        ...(checkOnly ? { checkOnly } : {}),
        ...(workspace.asPublished ? { publishesHere: true } : {}),
      },
      { id: workspace.id, name: workspace.name },
    )
  const checksIn = (workspace: Workspace) => documentsIn(workspace, true)
  // Story 376: a workspace's files merge before its pages, on the same transaction.
  const workspaceSchema = options.nodeState
    ? createWorkspaceSchema(db, options.config, {
        nodeId: options.nodeId ?? 'node',
        nodeState: options.nodeState,
        takeViews: options.takeViews,
        settingsPublished: options.settingsPublished,
        ...(options.publicChanged ? { publicChanged: options.publicChanged } : {}),
      })
    : undefined
  // Story 789: every write to Main is held to what is scheduled.
  watchScheduled(db, { repository, ...(workspaceSchema ? { schema: workspaceSchema } : {}) })
  const packages =
    workspaceSchema &&
    createPackageTrials({
      db,
      schema: workspaceSchema,
      siteDir: options.config.siteDir,
      ...(options.stopping ? { signal: options.stopping } : {}),
    })
  // Story 920: its refusals are said to `told`, whoever publishes it.
  const filesFor = (
    told: Principal | null,
    /** Story 1220: why it isn't what was tried, asked as each is planned. */
    asTried?: TriedPackages['since'],
    publicReady?: ReadyPublicFiles,
  ): WorkspaceFileMerging | undefined =>
    workspaceSchema && {
      async plan(workspaceId, tx, before = []) {
        const planned = await workspaceSchema.plan(workspaceId, tx, before as FileMergePlan[])
        const fixes =
          (planned.heldBack ?? []).length > 0 &&
          fixesCodeIn(told, await new WorkspaceRepository(tx).byId(workspaceId))
        const kept = await Promise.all(
          (planned.inUse ?? []).map((one) => typeKeptTold(tx, told, one, workspaceId)),
        )
        const code = publishedCode(planned.writes, planned.befores)
        const refused =
          (await codeNotTaken(tx, code, options.config)) ??
          (await asTried?.(tx, workspaceId, [...(before as FileMergePlan[]), planned]))
        return {
          conflicts: [
            ...planned.conflicts.map((c) =>
              c.otherType
                ? `The definition ${c.path} is a type Main also made, under the same alias. Update the workspace from Main to join them, then publish.`
                : `The ${c.definition ? 'definition' : 'file'} ${c.path} was changed in both the workspace and Main.`,
            ),
            // Story 377: a component that would not work with Main's, saying where.
            ...planned.problems.map((p) => `A component would break: ${p}`),
            ...heldBackTold(planned.heldBack, fixes),
            ...[...planned.refusals, ...kept].map(
              (r) => `Main's definitions would not take the workspace's: ${r}`,
            ),
            ...(refused ? [refused] : []),
          ],
          // Story 382: what loses data, removes or renames, each accepted by name or kind.
          findings: planned.items
            .filter((i) => i.accept)
            .map((i) => ({
              id: i.id,
              kind: i.kind,
              says: `${i.says} Accept "${i.id}" or "${i.kind}" to go ahead.`,
              ...(countsOf(i) ? { counts: countsOf(i) as LossCounts } : {}),
            })),
          ready: planned,
          says: [
            ...planned.items.filter((i) => i.kind === 'gone-from-main').map((i) => i.says),
            ...planned.brokenBefore,
            ...codeWaits(code),
          ],
        }
      },
      async apply(tx, ready, undo) {
        const { writes, befores } = ready as FileMergePlan
        await filesInTheWay(
          tx,
          Object.entries(writes).map(([path, after]) => ({
            path,
            before: befores[path] ?? null,
            after,
          })),
        )
        const inUse = async (error: unknown): Promise<never> => {
          throw error instanceof TypeInUseRefused
            ? new FileMergeRefused(await typeKeptTold(tx, told, error.inUse))
            : error
        }
        const applied = await workspaceSchema
          .apply(tx, ready as FileMergePlan, undo, {
            told: true,
            hands: publishHands(db, conflicts, options.mediaFiles),
            ...(publicReady ? { ready: publicReady } : {}),
          })
          .catch(inUse)
        return {
          ...applied,
          async afterPages() {
            await applied.typesFree().catch(inUse)
            await applied.afterPages()
          },
        }
      },
    }
  /** Story 1000: what follows something published and couldn't be done then, tried each minute. */
  const unfinished: Array<{ name: string; work: () => Promise<void> }> = []
  const follow = async (name: string, work: () => Promise<void>): Promise<boolean> => {
    try {
      await work()
      return true
    } catch (error) {
      logger('publish').error('What follows "{name}" could not be done, and is tried again', {
        name,
        error,
      })
      unfinished.push({ name, work })
      return false
    }
  }

  /** Story 462: a workspace's merge plan, with what an extension upgraded since says of it. */
  const planned = async (workspace: Workspace) => {
    const plan = await previewWorkspaceMerge(db, repository, workspace)
    const found = await upgradedSince(
      db,
      workspace,
      plan,
      () => installedExtensions(options.config.siteDir),
      workspaceSchema ? (path) => workspaceSchema.textNow(path) : undefined,
    )
    return {
      plan,
      found: [...found, ...(await misplacedIn(workspace, plan))],
    }
  }
  /**
   * Story 492: the pages a staged change makes or moves to where their type is not
   * allowed. Nobody placed them here: they are one finding, accepted once.
   */
  const misplacedIn = async (workspace: Workspace, plan: MergePlan): Promise<MergeFinding[]> => {
    if (!workspace.stagedChanges?.length) return []
    const pages = new DocumentRepository(db, { ...repository, workspace: workspace.id })
    const types = new ContentTypeRepository(db, { nodeState: repository.nodeState, workspace })
    const placed = [
      ...plan.pages
        .filter((p) => p.page.made && p.page.kind === 'document')
        .map((p) => ({ key: p.page.key, name: p.name })),
      ...plan.pending.flatMap(({ pending }) =>
        pending.kind === 'move' && pending.key !== null && !pending.objectKind
          ? [{ key: pending.key, name: pending.name }]
          : [],
      ),
    ]
    const reads = new ReadAhead()
    reads.expect(
      'key',
      placed.map(({ key }) => normaliseUuid(key)),
    )
    const reader = pages.reading({ pages: reads })
    const standing: Array<{ name: string; typeKey: string; parentKey: string | null }> = []
    for (const { key, name } of placed) {
      const page = await reader.byKey(key)
      if (page) standing.push({ name, typeKey: page.contentTypeKey, parentKey: page.parentKey })
    }
    const refused = (await types.placementRefusals(standing)).flatMap((why, n) =>
      why ? [`"${standing[n]?.name}": ${why}`] : [],
    )
    if (refused.length === 0) return []
    const more = refused.length > 5 ? ` And ${refused.length - 5} more.` : ''
    return [
      {
        id: MISPLACED_PAGES,
        key: null,
        name: 'Pages placed where their type is not allowed',
        says: `${refused.length} page(s) arrive where their type is not allowed, as the change has them. ${refused.slice(0, 5).join(' ')}${more} Accept "${MISPLACED_PAGES}" to go ahead.`,
      },
    ]
  }
  const comments = createPageComments({
    db,
    repository,
    canSend: () => emailReady(options.email),
    itemsIn: async (workspace) => {
      const coverage = await workspaceCoverage(db, workspace, await merge.preview(workspace))
      return [
        ...coverage.workflows.flatMap((w) => w.items),
        ...coverage.uncovered,
        ...((await merge.losses?.(workspace)) ?? []).map((loss) => ({
          kind: LOSS_MARK,
          key: lossKey(loss.id),
          name: loss.title,
          version: loss.version,
        })),
      ]
    },
  })
  const translations = createTranslations({
    db,
    repository,
    locked: () => contentLocked(options.config),
    documentsIn,
    snapshot: async (id) => workspaceSchema?.snapshot(id),
    ...(options.translationService ? { service: options.translationService } : {}),
  })
  /** Whether each of these is open to somebody where its workspace has it. */
  const opensTo = async (
    told: Principal | null,
    list: readonly Workspace[],
    held: readonly { keys: readonly string[]; workspace: number }[],
    seesAll?: SeesAll,
  ): Promise<(key: string, workspace: number) => boolean> => {
    if (held.length === 0) return () => false
    const whole = new Set<number>()
    if (told) for (const one of list) if (await seesAll?.(told, one)) whole.add(one.id)
    const opens = await mayOpenWithin(db, told, held)
    return (key, workspace) => whole.has(workspace) || opens(key, workspace)
  }
  const openFindings = async (
    plan: MergePlan,
    workspace: Workspace,
    principal: Principal | undefined,
    seesAll: SeesAll | undefined,
  ): Promise<MergeFinding[]> => {
    const held = plan.findings.flatMap(({ tells }) =>
      tells ? [{ keys: tells.keys, workspace: workspace.id }] : [],
    )
    const opens = await opensTo(principal ?? null, [workspace], held, seesAll)
    return findingsTold(plan.findings, (key) => opens(key, workspace.id))
  }
  /** Story 816: a plan's findings name the pages this person may open, and no others. */
  const saidTo = async (
    plan: MergePlan,
    workspace: Workspace,
    principal?: Principal,
    seesAll?: SeesAll,
  ): Promise<MergePlan> => ({
    ...plan,
    findings: await findingsFor(
      await folderUsesTold(
        await movesTold(
          await openFindings(plan, workspace, principal, seesAll),
          principal ? personOpens(db, userActor(principal)) : async () => false,
        ),
        async (ids) => (principal ? readableIds(db, principal, ids) : new Set()),
      ),
      principal ? mayOpenPage(db, userActor(principal)) : async () => false,
    ),
    ...(plan.notes
      ? {
          notes: await notesTold(
            plan.notes,
            principal ? mayOpenParent(db, userActor(principal)) : async () => false,
            principal ? personOpens(db, userActor(principal)) : async () => false,
          ),
        }
      : {}),
  })
  /**
   * Story 945: the addresses publishing these workspaces could change, as they are now, and
   * whether it leaves every page at the one it had.
   */
  const addressesBefore = async (workspaces: readonly Workspace[]) => {
    if (tracker === NO_REDIRECT_TRACKING) return { before: [], kept: false }
    const moves = new Set<string>()
    let topLevel = false
    let opens = false
    for (const { id } of workspaces) {
      const found = await new DocumentRepository(db, {
        ...repository,
        workspace: id,
      }).workspaceAddresses()
      for (const key of found.moves) moves.add(key)
      topLevel ||= found.topLevel
      opens ||= found.opens
    }
    if (topLevel) return { before: await tracker.captureChildren(null), kept: false }
    if (moves.size > 0) return { before: await tracker.capture([...moves]), kept: false }
    return { before: [], kept: !opens }
  }
  /** The extensions whose settings publishing these workspaces writes. */
  const extensionSettingsIn = async (workspaces: readonly Workspace[]) => {
    const files = new WorkspaceFileRepository(db)
    const all = []
    for (const { id } of workspaces)
      all.push(...(await files.changes(id, SETTINGS_EXTENSIONS_PREFIX)))
    return settingsWritten(all.map(({ path, now }) => ({ path, after: now ?? null })))
  }
  // Story 1151: what a restore is told as, its change being the publish's own.
  const mediaTold = createMediaEventSink({ webhooks: options.webhooks })
  const libraryTold = createElementEventSink({ webhooks: options.webhooks })
  const merge: WorkspaceMerging = {
    ...(packages ? { packages } : {}),
    async stateRefusals(workspaces, _plan, principal) {
      const list: readonly Workspace[] = Array.isArray(workspaces)
        ? workspaces
        : [workspaces as Workspace]
      return (
        await Promise.all(
          list.map((w) => stagedMediaRefusals(db, options.mediaFiles.store, w.key, principal)),
        )
      ).flat()
    },
    async preview(workspace, principal, seesAll) {
      const { plan, found } = await planned(workspace)
      return saidTo(
        { ...plan, findings: [...plan.findings, ...found] },
        workspace,
        principal,
        seesAll,
      )
    },
    async losses(workspace) {
      const { plan, found } = await planned(workspace)
      return lossesOf(
        { ...plan, findings: [...plan.findings, ...found] },
        (await workspaceSchema?.plan(workspace.id))?.items ?? [],
      )
    },
    async pagesOf(workspace, id) {
      if (id.startsWith(PAGE_DELETED))
        return deletedPages(db, workspace.id, id.slice(PAGE_DELETED.length))
      const items = (await workspaceSchema?.plan(workspace.id))?.items ?? []
      return losingPages(db, items, id, workspace.id)
    },
    async waiting(workspace) {
      const staged = workspace.stagedChanges ?? []
      if (!staged.some((c) => c.extensions?.length)) return []
      return waitingIn(staged, installedExtensions(options.config.siteDir)).map((w) => w.says)
    },
    async run(chosen, principal, run) {
      const list: readonly Workspace[] = Array.isArray(chosen) ? chosen : [chosen as Workspace]
      const tried = run.rehearse ? undefined : await packages?.before(list)
      if (tried?.changes) {
        // Whatever else is in its way is said without the wait; one at its time was just tried out.
        if (!run.scheduledFor) {
          const { still: _still, closing: _closing, ...asked } = run
          const rehearsed = await merge.run(chosen, principal, { ...asked, rehearse: true })
          if (!rehearsed.ok) return rehearsed
        }
        const refused = await tried.refused()
        if (refused)
          return {
            ok: false,
            blockers: [refused],
            plan: await saidTo(
              await previewWorkspaceMerge(db, repository, list[0] as Workspace),
              list[0] as Workspace,
              principal,
              run.seesAll,
            ),
          }
      }
      const names = list.map((w) => `"${w.name}"`).join(', ')
      // Story 462: a staged change waits until this site runs the extension versions it names.
      const naming = list.some((w) => w.stagedChanges?.some((c) => c.extensions?.length))
      const installed = naming ? installedExtensions(options.config.siteDir) : new Map()
      const waiting = list.flatMap((w) =>
        waitingIn(w.stagedChanges ?? [], installed).map((x) =>
          list.length > 1 ? `In "${w.name}": ${x.says}` : x.says,
        ),
      )
      if (waiting.length > 0)
        return {
          ok: false,
          blockers: [...new Set(waiting)],
          plan: await saidTo(
            await previewWorkspaceMerge(db, repository, list[0] as Workspace),
            list[0] as Workspace,
            principal,
            run.seesAll,
          ),
        }
      const findings = new Map<number, MergeFinding[]>()
      let planning = 0
      for (const workspace of list) {
        const { plan, found } = await planned(workspace)
        planning += plan.pages.length
        if (found.length > 0) findings.set(workspace.id, found)
      }
      letGo(planning)
      // Story 659: a live file a staged change's own replaces is a change to its media.
      const kept = (
        await Promise.all(
          list.map(async (w) =>
            (
              await stagedMediaRefusals(db, options.mediaFiles.store, w.key, principal)
            ).map((r) => (list.length > 1 ? `In "${w.name}": ${r}` : r)),
          ),
        )
      ).flat()
      if (kept.length > 0)
        return {
          ok: false,
          blockers: kept,
          plan: await saidTo(
            await previewWorkspaceMerge(db, repository, list[0] as Workspace),
            list[0] as Workspace,
            principal,
            run.seesAll,
          ),
        }
      // Story 493: a save made on disk while the site ran is a change of its own, not this merge's.
      await workspaceSchema?.reconcile()
      const { before, kept: addressesKept } = run.rehearse
        ? { before: [], kept: false }
        : await addressesBefore(list)
      const bundles = await bundlesOf(
        db,
        list.map((w) => w.id),
      )
      const settings = await extensionSettingsIn(list)
      const mediaFrom = await latestCheckpoint(db)
      const filesHeld = new Map<string, string[]>()
      let late = false
      let nudge = false
      const after = async (work: () => Promise<void>) => {
        const done = await follow(names, work)
        late ||= !done
        return done
      }
      const back = run.rehearse ? [] : await undoneFiles(db, list)
      const publish = (publicReady?: ReadyPublicFiles) => {
        const told = run.told === undefined ? principal : run.told
        const files = filesFor(told, tried?.since, publicReady)
        const holds = askedOnce(deleted.holds)
        return runWorkspaceMerge(list, {
          ...(findings.size > 0 ? { findings } : {}),
          db,
          repository,
          convert: convertValue,
          events: contentEvents,
          actor: userActor(principal, {
            ...run.origin,
            via: `publishing ${run.release ? `the release "${run.release.name}"` : `${list.length > 1 ? 'the workspaces' : 'the workspace'} ${names}`}${run.scheduledFor ? `, scheduled for ${describeTime(run.scheduledFor)}` : ''}`,
          }),
          userId: run.userId,
          userKey: principal.id,
          accepted: run.accepted,
          rehearse: run.rehearse,
          ...(run.changeKey ? { changeKey: run.changeKey } : {}),
          ...(run.appliedChanges ? { appliedChanges: run.appliedChanges } : {}),
          ...(files ? { files } : {}),
          ...(run.still ? { still: run.still } : {}),
          mayOpen: async (tx, ids) => (told ? readableIds(tx, told, ids) : new Set()),
          mayOpenPage: (tx) => (told ? mayOpenPage(tx, userActor(told)) : async () => false),
          follow: after,
          ahead: async () => {
            if (!run.rehearse) {
              for (const w of list)
                filesHeld.set(w.key, await stagedKeys(options.mediaFiles.store, w.key))
              // Again, in case they were cleared away meanwhile.
              if (back.length > 0) await deleted.bringBack(back)
            }
            await askOfBinned(db, list, principal, holds)
          },
          binBack: (tx, undo, runId) => putBackInBin(tx, { ...undo, runId }, principal, holds),
          closing: async (tx, made) => {
            for (const w of list) await noteToPutLive(tx, w, filesHeld.get(w.key) ?? [])
            await tracker.keep(tx, before)
            const untils = new WorkspaceUntilRepository(tx)
            for (const w of list) {
              const { up = [], down } = made.pages.get(w.id) ?? {}
              if (!w.changeOnly || !w.takesDown)
                await untils.published(w.id, up, list.length > 1 ? undefined : run.until)
              else
                await untils.passedOver(
                  w.id,
                  w.takesDown,
                  w.takesDown.pages.flatMap((p) => (down?.has(p.key) ? [] : [p.name])),
                )
            }
            await run.closing?.(tx, made)
            await importPublishedAs(tx, bundles, made.id)
            // Story 676: who let its staged changes through where they were made, unless approved here.
            const carried = list
              .flatMap((w) => w.stagedChanges ?? [])
              .flatMap((c) => c.approvals ?? [])
            const changes = new ChangeRepository(tx)
            if (
              carried.length > 0 &&
              !run.approved &&
              !(await changes.byId(made.id))?.approvals?.length
            )
              await changes.setApprovals(made.id, carried)
          },
          toldOf: toldOfPublish,
          ...(run.scheduledFor ? { scheduledFor: run.scheduledFor } : {}),
          ...(run.answers ? { answers: run.answers } : {}),
          ...(run.release ? { release: run.release } : {}),
          restored: async (tx, { kind, key, binnedFrom }) => {
            const actor = userActor(principal, run.origin)
            if (kind === 'media')
              await mediaTold.record(tx, { type: 'restored', key, binnedFrom }, actor)
            else {
              const type = kind === 'folder' ? 'folderRestored' : 'restored'
              await libraryTold.record(tx, { type, key, binnedFrom }, actor)
            }
            const merging = list.map(({ id }) => id)
            await conflicts.itemsWritten(tx, [key], normaliseUuid(principal.id), merging)
            nudge = true
          },
          folderBinned: (tx, key) =>
            libraryTold.record(
              tx,
              { type: 'folderTrashed', key },
              userActor(principal, run.origin),
            ),
          // Story 669: what a workflow covers goes to Main only on its approval, whoever merges.
          publishRefusal: async (key, action) =>
            run.approved || (contentLocked(options.config) && decidedElsewhere(list, key, action))
              ? undefined
              : coveredWordsOf(await coveredInMain(db, [{ key, does: action }])),
          publishRefusals: async (keys, action) => {
            const out = new Map<string, string>()
            if (run.approved) return out
            const locked = contentLocked(options.config)
            const workflows = await readWorkflows(db)
            if (workflows.length === 0) return out
            for (const key of keys) {
              if (locked && decidedElsewhere(list, key, action)) continue
              const why = coveredWordsOf(
                await coveredInMain(db, [{ key, does: action }], workflows),
              )
              if (why) out.set(normaliseUuid(key), why)
            }
            return out
          },
        })
      }
      if (back.length > 0) await deleted.bringBack(back)
      let outcome: WorkspaceMergeOutcome | undefined
      try {
        outcome =
          workspaceSchema && !run.rehearse
            ? await workspaceSchema.withPublic(
                list.map(({ id }) => id),
                publish,
              )
            : await publish()
      } finally {
        if (back.length > 0 && !outcome?.ok) await deleted.putAway(back)
      }
      if (!outcome.ok) {
        const { telling = [], blockers, ...refused } = outcome
        const told = run.told === undefined ? principal : run.told
        return {
          ...refused,
          blockers: blockersTold(
            blockers,
            telling,
            await opensTo(told, list, telling, run.seesAll),
          ),
          plan: await saidTo(outcome.plan, list[0] as Workspace, principal, run.seesAll),
        }
      }
      const { extensionSettings } = options
      if (outcome.rehearsed)
        return extensionSettings
          ? warned(outcome, await settingsSaid(settings, extensionSettings.tried))
          : outcome
      if (nudge) options.nudgeEvents?.()
      // Story 659: what a staged change carried goes live with its merge, and only then.
      for (const w of list) await after(() => putHeldFilesLive(db, options.mediaFiles.store, w.key))
      await after(media.finishDeleting)
      await sweepStaged(db, options.mediaFiles.store)
      noteChange(addressesKept)
      cache?.invalidate()
      const shown = cache?.media
      if (shown) await after(() => mediaToldSince(db, shown, mediaFrom))
      await after(() => tracker.commit(before))
      const made = warned(outcome, [
        ...(late ? [PUBLISHED_NOT_FINISHED] : []),
        ...(extensionSettings ? await settingsSaid(settings, extensionSettings.settled) : []),
      ])
      await run.made?.(made)
      if (!tried?.changes) return made
      return warned(made, await packagesSaid(db, options.config.siteDir, options.stopping))
    },
    async takeDown(tx, workspace, pages, by) {
      const inIt = createWorkspaceOperations(
        { db: tx, repository, refusalReason },
        { id: workspace.id, name: workspace.name },
      )
      const main = new NodeRepository(tx)
      for (const page of pages) {
        const node = await main.byKey(page.key)
        if (!node || node.trashed) continue
        if (node.objectType === ObjectTypes.Element) {
          await new DocumentRepository(tx, { ...repository, kind: 'element' })
            .inWorkspace(workspace.id)
            .unpublish(page.key, page.cultures)
          continue
        }
        const done = await inIt.unpublish(
          systemActor('publishing', { user: by }),
          page.key,
          page.cultures,
        )
        if (!done.ok) throw new Error(`"${page.name}" could not be taken down: ${done.reason}`)
      }
    },
    follow,
    async finish() {
      for (const each of unfinished.splice(0))
        await db.locks.withLock(Locks.Schema, each.work).catch((error: unknown) => {
          unfinished.push(each)
          logger('publish').warning('What follows "{name}" still can’t be done: {error}', {
            name: each.name,
            error: String(error),
          })
        })
    },
    async settle(workspace) {
      await putHeldFilesLive(db, options.mediaFiles.store, workspace.key)
      await sweepStaged(db, options.mediaFiles.store)
      cache?.invalidate()
    },
  }
  const oneStep = {
    db,
    repository,
    merge: () => merge,
    snapshot: async (id: number) => workspaceSchema?.snapshot(id),
  }
  const deleteFolder = createDeletingFolder(oneStep)
  const restoreOne = createRestoring(oneStep)
  return {
    valueIntake: repository.valueIntake,
    tracker,
    approvals,
    merge,
    comments,
    translations,
    documents,
    documentsIn: (workspace: Workspace, toAsk = false) => documentsIn(workspace, false, toAsk),
    checks,
    checksIn,
    mediaIn,
    elementsIn: (workspace: Workspace) => elementsIn(workspace),
    unopened,
    tried,
    media,
    elements,
    restoring,
    conflicts,
    fileWinners(next) {
      winners = next
    },
  }
}
