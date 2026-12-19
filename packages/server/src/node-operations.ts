/**
 * Every document and media write, whoever starts it (stories 165 and 170): the
 * operations with their approvals and redirect tracking. Built once per node
 * and shared by the Management API, the jobs and the command line, so a worker
 * (story 223) publishes a schedule exactly as an editor's node does.
 */

import type { Principal } from '@crombolo/api-management/domain'
import {
  actorUserKey,
  createDocumentOperations,
  createElementOperations,
  createMediaOperations,
  createWorkspaceOperations,
  type DocumentOperations,
  type ElementOperations,
  type EventSink,
  type ItemCheck,
  type MediaOperations,
  type MergeFinding,
  type MergePlan,
  MISPLACED_PAGES,
  type ProtectedAction,
  previewWorkspaceMerge,
  runWorkspaceMerge,
  SILENT,
  userActor,
  type WorkspaceFileMerging,
  type WorkspaceMergeOutcome,
  workspaceAuditSink,
} from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type ApprovalScheduleEntry,
  appendCacheInstruction,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  type NodeSchemaState,
  PageCommentRepository,
  ReadAhead,
  RedirectRepository,
  type Workspace,
} from '@crombolo/data'
import type { PublishedCache } from '@crombolo/render'
import { createElementPort } from './adapters/elements.ts'
import {
  ApprovalRefused,
  type Approvals,
  approvalsGate,
  createApprovals,
  describeSchedule,
} from './approvals.ts'
import { type CromboloConfig, contentLocked } from './config.ts'
import {
  createElementEventSink,
  createMediaEventSink,
  workspaceElementEventSink,
} from './content-events.ts'
import type { ContentNotifier } from './content-notifications.ts'
import { writeDomainsFor } from './domains.ts'
import { type EmailPort, emailReady } from './email.ts'
import {
  createExtensionRootCheck,
  protectedPageReason,
  sweepExtensionTypes,
} from './extension-root.ts'
import { installedExtensions, upgradedSince, waitingIn } from './extension-versions.ts'
import { createFileIntake, TemporaryFileMissingError } from './file-intake.ts'
import { createFileItemCheck, type FileWinners } from './file-items.ts'
import type { MediaFileStore } from './media-files.ts'
import { createPageComments, type PageComments } from './page-comments.ts'
import { createRedirectTracker, NO_REDIRECT_TRACKING, type RedirectTracker } from './redirects.ts'
import { promoteStaged, stagedMediaRefusals, sweepStaged } from './staged-media.ts'
import {
  createTranslations,
  type TranslationServiceOptions,
  type Translations,
} from './translation.ts'
import type { WebhookService } from './webhooks.ts'
import { type ConflictWatch, createConflictWatch } from './workspace-conflicts.ts'
import { workflowApproves } from './workspace-requests.ts'
import { createWorkspaceSchema, type FileMergePlan } from './workspace-schema.ts'

export interface NodeOperations {
  valueIntake: ReturnType<typeof createFileIntake>
  tracker: RedirectTracker
  approvals: Approvals
  documents: DocumentOperations
  /** The document operations in a workspace (story 375). */
  documentsIn(workspace: Workspace): DocumentOperations
  /** Its media and Library operations (story 390). */
  mediaIn(workspace: Workspace): MediaOperations
  elementsIn(workspace: Workspace): ElementOperations
  media: MediaOperations
  /** Every Library write (story 361). */
  elements: ElementOperations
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

/** A workspace's merge: what it would do, and doing it, as the person merging. */
export interface WorkspaceMerging {
  preview(workspace: Workspace): Promise<MergePlan>
  /** Story 462: why a staged workspace waits: the extension versions its changes name, not run here. */
  waiting?(workspace: Workspace): Promise<string[]>
  /** One workspace, several as one, or `only` one page of a person's own. */
  run(
    workspaces: Workspace | readonly Workspace[],
    principal: Principal,
    options: {
      userId?: number
      accepted?: readonly string[]
      rehearse?: boolean
      only?: string | readonly string[]
      /** Story 411: what a merge of those pages alone does. */
      onlyKind?: 'publish' | 'unpublish' | 'move' | 'reorder' | 'delete'
      /** Story 383: the identity its change takes, and the changes from other sites it applies. */
      changeKey?: string
      appliedChanges?: ReadonlyArray<{ key: string; name: string | null }>
      /**
       * Story 664: the workspace's request was approved, so what it publishes and takes down
       * is not asked about again; with `publishAt`, each is scheduled for that time instead.
       */
      approved?: { publishAt: Date | null }
    },
  ): Promise<WorkspaceMergeOutcome>
  /**
   * What stands in the way of a merge by this person as things are, asked again as it runs:
   * a page's open approval request its workflow's edit rule keeps (story 656), and a live
   * media file a staged change's own would replace that they may not change (story 659).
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
  /** Absent only in tests of the API's contract: nothing is cached, so nothing is tracked. */
  cache?: PublishedCache
  nodeState?: NodeSchemaState
  nodeId?: string
  /** Who a redirect's cache instruction says it is from; the node, unless said otherwise. */
  instructedBy?: string
  mediaFiles: MediaFileStore
  email?: EmailPort
  notifier?: ContentNotifier
  /** Where document operations announce what they did; nothing hears them when absent. */
  contentEvents?: EventSink
  webhooks?: WebhookService
  nudgeEvents?: () => void
  backOfficeUrl?: string
  /** Where a large media branch's write is queued (story 246); made in the request when absent. */
  background?: (queuedBy: string) => { enqueue(name: string, payload: unknown): Promise<string> }
  /** Takes this server's views as they are on disk now, and answers their hash (story 609). */
  takeViews?: () => Promise<string | undefined>
  /** The site's translation service (story 600), bounded, and where its tries are queued. */
  translationService?: TranslationServiceOptions
}

/** What accepts every page with open comments in a merge (story 583). */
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
    valueIntake: createFileIntake(options.mediaFiles),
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
    afterCommit(event, actor) {
      watchedEvents.afterCommit?.(event, actor)
      if (event.type === 'binEmptied' || event.type === 'deleted') sweepTypes()
    },
  }
  const tracker = cache
    ? createRedirectTracker({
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
  // Approvals publish through the operations too, so what an approval publishes
  // is cached, tracked and announced as any publish is.
  let documents: DocumentOperations | undefined
  const approvals = createApprovals({
    db,
    nodeState: options.nodeState,
    email: options.email,
    backOfficeUrl: options.backOfficeUrl,
    notifier: options.notifier,
    nudge: options.nudgeEvents,
    publisher: {
      publish: (key, cultures, actor, approvedHead) =>
        (documents as DocumentOperations).publish(actor, key, {
          cultures,
          expectedHead: approvedHead,
        }),
      unpublish: (key, cultures, actor) =>
        (documents as DocumentOperations).unpublish(actor, key, cultures),
      schedule: (key, entries, actor) =>
        (documents as DocumentOperations).schedule(actor, key, entries),
    },
  })
  documents = createDocumentOperations({
    db,
    repository,
    events: contentEvents,
    approvals: approvalsGate(approvals),
    redirects: tracker,
    onChange: () => cache?.invalidate(),
    afterDomains: (node, assignment) =>
      writeDomainsFor(db, options.config.siteDir, node, assignment),
    refusalReason,
    checkItem,
    protectedPage,
  })
  const media = createMediaOperations({
    db,
    repository,
    events: watched(
      createMediaEventSink({ webhooks: options.webhooks, nudge: options.nudgeEvents }),
    ),
    files: options.mediaFiles,
    // Only the items it touched: a media change leaves the pages alone (story 197).
    onChange: (change) => cache?.media?.apply(change),
    refusalReason,
    background: options.background,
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
      createElementEventSink({ webhooks: options.webhooks, nudge: options.nudgeEvents }),
    ),
    onChange: () => cache?.invalidate(),
  })
  /** A workspace's media and Library (story 390): audited, announced nowhere else. */
  const mediaIn = (workspace: Workspace): MediaOperations =>
    createMediaOperations({
      db,
      repository: { ...repository, workspace: workspace.id },
      events: workspaceAuditSink(workspace.name),
      files: options.mediaFiles,
      refusalReason,
    })
  const elementsIn = (workspace: Workspace): ElementOperations =>
    createElementOperations({
      db,
      store: (tx) =>
        createElementPort(tx, {
          nodeState: options.nodeState,
          nodeId: options.nodeId,
          valueIntake: repository.valueIntake,
          workspace: workspace.id,
        }),
      events: workspaceElementEventSink(workspace.name),
    })
  /** The document operations in a workspace (story 375): its pages, audited, announced nowhere else. */
  const documentsIn = (workspace: Workspace): DocumentOperations =>
    createWorkspaceOperations(
      {
        db,
        repository,
        refusalReason,
        checkItem,
        protectedPage,
        approvedHere: (principal, key, act) => workflowApproves(db, workspace, principal, key, act),
      },
      { id: workspace.id, name: workspace.name },
    )
  const gate = approvalsGate(approvals)
  // Story 376: a workspace's files merge before its pages, on the same transaction.
  const workspaceSchema = options.nodeState
    ? createWorkspaceSchema(db, options.config, {
        nodeId: options.nodeId ?? 'node',
        nodeState: options.nodeState,
        takeViews: options.takeViews,
      })
    : undefined
  const files: WorkspaceFileMerging | undefined = workspaceSchema && {
    async plan(workspaceId, tx) {
      const planned = await workspaceSchema.plan(workspaceId, tx)
      return {
        conflicts: [
          ...planned.conflicts.map((c) =>
            c.otherType
              ? `The definition ${c.path} is a type Main also made, under the same alias. Update the workspace from Main to join them, then merge.`
              : `The ${c.definition ? 'definition' : 'file'} ${c.path} was changed in both the workspace and Main.`,
          ),
          // Story 377: a component that would not work with Main's, saying where.
          ...planned.problems.map((p) => `A component would break: ${p}`),
          ...planned.refusals.map((r) => `Main's definitions would not take the workspace's: ${r}`),
        ],
        // Story 382: what loses data, removes or renames, each accepted by name or kind.
        findings: planned.items
          .filter((i) => i.accept)
          .map((i) => ({
            id: i.id,
            kind: i.kind,
            says: `${i.says}${i.pages ? ` ${i.pages} page(s) hold a value for it.` : ''} Accept "${i.id}" or "${i.kind}" to go ahead.`,
          })),
        ready: planned,
      }
    },
    async apply(tx, ready, undo) {
      const applied = await workspaceSchema.apply(tx, ready as FileMergePlan, undo)
      const written = Object.keys((ready as FileMergePlan).writes)
      return {
        ...applied,
        // Story 400: once Main's files are in place, the workspaces still open hear of them.
        async after() {
          await applied.after()
          for (const path of written) await conflicts.fileWritten(db, path)
        },
      }
    },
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
      found: [...found, ...(await misplacedIn(workspace, plan)), ...(await stillOpenIn(workspace))],
    }
  }
  /** Story 583: each page with open threads, which the merge ends with the workspace. */
  const stillOpenIn = async (workspace: Workspace): Promise<MergeFinding[]> =>
    (await new PageCommentRepository(db).openIn(workspace.id)).map(({ key, name, threads }) => ({
      id: `${OPEN_COMMENTS}:${key}`,
      key,
      name,
      says: `"${name}" has ${threads === 1 ? 'an open comment' : `${threads} open comments`}, deleted with the workspace.`,
    }))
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
  })
  const translations = createTranslations({
    db,
    repository,
    enabled: () => options.config.workspaces,
    locked: () => contentLocked(options.config),
    documentsIn,
    snapshot: async (id) => workspaceSchema?.snapshot(id),
    ...(options.translationService ? { service: options.translationService } : {}),
  })
  /** Story 656: a merge keeps to each page's open request as a direct save would. */
  const approvalRefusals = async (
    list: readonly Workspace[],
    plan: MergePlan,
    principal: Principal,
    only?: { keys?: readonly string[]; kind?: string },
  ): Promise<string[]> => {
    const keys = only?.keys?.map(normaliseUuid)
    const candidates = plan.pages.filter(
      ({ page }) =>
        page.kind === 'document' && !page.made && (!keys || keys.includes(normaliseUuid(page.key))),
    )
    // One read says which pages have a request open; the rest ask nothing more.
    const open = await approvals.withOpenRequest(candidates.map((p) => p.page.key))
    const waiting = candidates.filter((p) => open.has(normaliseUuid(p.page.key)))
    if (waiting.length === 0) return []
    const locked = contentLocked(options.config)
    const sentFor = async (action: 'publish' | 'unpublish') => {
      if (only?.kind !== undefined && only.kind !== action) return new Set<string>()
      const asked = waiting
        .filter((p) => (action === 'publish' ? p.publish : p.unpublish) !== null)
        .map((p) => p.page.key)
        .filter((key) => !(locked && decidedElsewhere(list, key, action)))
      if (asked.length === 0) return new Set<string>()
      return new Set(
        [...(await gate.publishRefusals(principal, asked, action)).keys()].map(normaliseUuid),
      )
    }
    const sent = { publish: await sentFor('publish'), unpublish: await sentFor('unpublish') }
    const out: string[] = []
    for (const pagePlan of waiting) {
      const key = normaliseUuid(pagePlan.page.key)
      const changes = only?.kind === undefined && pagePlan.take.some((f) => f.field !== '@access')
      const sends = sent.publish.has(key) || sent.unpublish.has(key)
      if (!changes && !sends) continue
      const refused = await approvals.mergeRefusal(principal, pagePlan.page.key, { changes, sends })
      if (refused) out.push(`"${pagePlan.name}": ${refused}`)
    }
    return out
  }
  const merge: WorkspaceMerging = {
    async stateRefusals(workspaces, plan, principal) {
      const list: readonly Workspace[] = Array.isArray(workspaces)
        ? workspaces
        : [workspaces as Workspace]
      return [
        ...(await approvalRefusals(list, plan, principal)),
        ...(
          await Promise.all(
            list.map((w) => stagedMediaRefusals(db, options.mediaFiles.store, w.key, principal)),
          )
        ).flat(),
      ]
    },
    async preview(workspace) {
      const { plan, found } = await planned(workspace)
      return found.length > 0 ? { ...plan, findings: [...plan.findings, ...found] } : plan
    },
    async waiting(workspace) {
      const staged = workspace.stagedChanges ?? []
      if (!staged.some((c) => c.extensions?.length)) return []
      return waitingIn(staged, installedExtensions(options.config.siteDir)).map((w) => w.says)
    },
    async run(chosen, principal, run) {
      const list: readonly Workspace[] = Array.isArray(chosen) ? chosen : [chosen as Workspace]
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
          plan: await previewWorkspaceMerge(db, repository, list[0] as Workspace),
        }
      const findings = new Map<number, MergeFinding[]>()
      if (run.only === undefined)
        for (const workspace of list) {
          const { found } = await planned(workspace)
          if (found.length > 0) findings.set(workspace.id, found)
        }
      // Story 656: a page's open request is kept to its workflow's edit rule, before anything is written.
      const only =
        run.only === undefined && run.onlyKind === undefined
          ? undefined
          : {
              ...(run.only === undefined
                ? {}
                : { keys: typeof run.only === 'string' ? [run.only] : run.only }),
              ...(run.onlyKind === undefined ? {} : { kind: run.onlyKind }),
            }
      const plans = await Promise.all(list.map((w) => previewWorkspaceMerge(db, repository, w)))
      const kept = (
        await Promise.all(
          list.map(async (w, n) =>
            [
              ...(await approvalRefusals(list, plans[n] as MergePlan, principal, only)),
              // Story 659: a live file a staged change's own replaces is a change to its media.
              ...(only === undefined
                ? await stagedMediaRefusals(db, options.mediaFiles.store, w.key, principal)
                : []),
            ].map((r) => (list.length > 1 ? `In "${w.name}": ${r}` : r)),
          ),
        )
      ).flat()
      if (kept.length > 0) return { ok: false, blockers: kept, plan: plans[0] as MergePlan }
      // Story 493: a save made on disk while the site ran is a change of its own, not this merge's.
      await workspaceSchema?.reconcile()
      const outcome = await runWorkspaceMerge(list, {
        ...(findings.size > 0 ? { findings } : {}),
        db,
        repository,
        events: contentEvents,
        actor: userActor(principal, {
          via: `a merge of ${list.length > 1 ? 'the workspaces' : 'the workspace'} ${names}`,
        }),
        userId: run.userId,
        userKey: principal.id,
        accepted: run.accepted,
        rehearse: run.rehearse,
        ...(run.only === undefined ? {} : { only: run.only }),
        ...(run.onlyKind === undefined ? {} : { onlyKind: run.onlyKind }),
        ...(run.changeKey ? { changeKey: run.changeKey } : {}),
        ...(run.appliedChanges ? { appliedChanges: run.appliedChanges } : {}),
        ...(files ? { files } : {}),
        ...(run.approved?.publishAt && run.approved.publishAt.getTime() > Date.now()
          ? { publishAt: run.approved.publishAt }
          : {}),
        publishRefusal: async (key, action) =>
          run.approved || (contentLocked(options.config) && decidedElsewhere(list, key, action))
            ? undefined
            : gate.publishRefusal(principal, key, action),
        publishRefusals: async (keys, action) => {
          if (run.approved) return new Map()
          const locked = contentLocked(options.config)
          return gate.publishRefusals(
            principal,
            keys.filter((key) => !(locked && decidedElsewhere(list, key, action))),
            action,
          )
        },
      })
      if (!outcome.ok || outcome.rehearsed) return outcome
      // Story 659: what a staged change carried goes live with its merge, and only then.
      if (only === undefined)
        for (const w of list) await promoteStaged(options.mediaFiles.store, w.key)
      await sweepStaged(db, options.mediaFiles.store)
      cache?.invalidate()
      // Story 656: what the save does to each changed page's open request, as a direct save does.
      const onlyKeys = only?.keys && new Set(only.keys.map(normaliseUuid))
      const mergedKeys = new Set(outcome.merged.map((m) => normaliseUuid(m.key)))
      const saved =
        only?.kind !== undefined
          ? []
          : plans.flatMap((plan) =>
              plan.pages
                .filter(
                  ({ page, take }) =>
                    page.kind === 'document' &&
                    !page.made &&
                    (!onlyKeys || onlyKeys.has(normaliseUuid(page.key))) &&
                    take.some((f) => f.field !== '@access') &&
                    mergedKeys.has(normaliseUuid(page.key)),
                )
                .map(({ page }) => page.key),
            )
      const stillOpen = await approvals.withOpenRequest(saved)
      for (const key of saved)
        if (stillOpen.has(normaliseUuid(key))) await approvals.afterSave(principal, key)
      // A page a workflow covers arrives as a draft, and its publish waits for approval.
      for (const page of outcome.forApproval) {
        const comment = `Merged from ${list.length > 1 ? 'the workspaces' : 'the workspace'} ${names}`
        const send = (said: string, schedule?: ApprovalScheduleEntry[]) =>
          approvals.send(principal, page.key, page.action, page.cultures, said, schedule)
        // Story 423: the times it carries wait for the approval with it.
        const schedule = (page.schedule ?? []).map((e) => ({
          culture: e.culture,
          publishTime: e.publishTime ? new Date(e.publishTime) : null,
          unpublishTime: e.unpublishTime ? new Date(e.unpublishTime) : null,
        }))
        if (schedule.length === 0) {
          await send(comment)
          continue
        }
        try {
          await send(comment, schedule)
        } catch (error) {
          if (!(error instanceof ApprovalRefused) || error.status !== 400) throw error
          // A time the workflow does not take, or one already past: said, for its approvers.
          await send(`${comment}\n\nIt was to be ${describeSchedule(page.action, schedule)}.`)
        }
      }
      return outcome
    },
  }
  return {
    valueIntake: repository.valueIntake,
    tracker,
    approvals,
    merge,
    comments,
    translations,
    documents,
    documentsIn,
    mediaIn,
    elementsIn,
    media,
    elements,
    conflicts,
    fileWinners(next) {
      winners = next
    },
  }
}
