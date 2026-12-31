/**
 * Story 785: one request for each publishing action, the same for the back office, the command
 * line and a site's own back-office code (`@crombolo/crombolo/publishing`). The route is the
 * site's: in the caller's workspace, in Main directly, or through a workspace named after the
 * page that is merged at once or sent for approval. It opens, writes, merges and undoes what it
 * opened. docs/workspaces.md, "Publishing in one request".
 */

import type { Principal } from '@crombolo/api-management/domain'
import { mayChangeAt } from '@crombolo/api-management/domain'
import type { CoveredWrite } from '@crombolo/content'
import {
  type ActorOrigin,
  type DocumentInput,
  type DocumentOperations,
  type ElementOperations,
  inBinRefusal,
  LIVE_WITH_WORKSPACE,
  MADE_IN_WORKSPACE,
  type Refusal,
  SCHEDULE_THE_WORKSPACE,
  type ScheduleEntry,
  userActor,
} from '@crombolo/content'
import { type DocumentValue, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  asServer,
  type Db,
  DocumentRepository,
  goingAhead,
  InTheWayError,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  type Workspace,
} from '@crombolo/data'
import { ACCEPT_SCHEDULED, askBeforeServing } from './scheduled-in-main.ts'
import { coveredInMain, withoutApprovalInMain } from './workspace-requests.ts'

export const PUBLISHING_ACTIONS = [
  'save-draft',
  'publish',
  'schedule',
  'unpublish',
  'bring-back',
  'workspace',
] as const
export type PublishingAction = (typeof PUBLISHING_ACTIONS)[number]

/** A page as an answer names it. */
export interface PublishedPage {
  key: string
  name: string
  changed: boolean
}

interface Place {
  key: string
  name: string
}

/** Where the work went: the caller's workspace, Main directly, or Main from a workspace. */
export type PublishingRoute = 'workspace' | 'main' | 'to-main'

export type PublishingAnswer =
  | {
      outcome: 'done'
      route: PublishingRoute
      name: string
      pages: PublishedPage[]
      workspace: Place | null
      changeId: string | null
      takes: Place[]
      warnings: string[]
      dryRun?: true
      /** Story 1118: the change made of it, with `asChange`, which is not published yet. */
      change?: Place
    }
  | {
      /** Story 788: a workspace goes live at `at`, all of it. */
      outcome: 'scheduled'
      name: string
      at: string
      workspace: Place | null
      pages: PublishedPage[]
      warnings: string[]
      dryRun?: true
    }
  | {
      outcome: 'sent' | 'needs-approval'
      name: string
      workflow: { name: string }
      workflows: string[]
      workspace: Place | null
      pages: PublishedPage[]
      dryRun?: true
    }
  | {
      outcome: 'refused'
      reasons: string[]
      keptIn: Place | null
      /** Where it stopped: the checks, the work itself, or publishing it. */
      stage: 'check' | 'work' | 'publish'
      kind?: string
      errors?: Array<{ alias: string; culture: string | null; messages: string[] }>
      blocked?: Array<{ name: string; reasons: string[] }>
      covered?: { workflow: string; page: string }
      /** Story 887: the languages to name, for one that named none. */
      languages?: string[]
      dryRun?: true
    }

/** What the request asks, read from its body. */
export interface PublishingAsked {
  page: string | null
  values: Record<string, unknown> | null
  cultures: string[] | null
  below: boolean
  publishAt: Date | null
  unpublishAt: Date | null
  /** The back office's *Schedule publish*: each language's own times, as Umbraco's publish takes them. */
  schedules: ScheduleEntry[] | null
  /** The back office's *Publish with descendants*: a branch publish, its drafts below included or not. */
  includeUnpublished: boolean | null
  into: { key: string } | { name: string } | null
  workspace: string | null
  send: boolean
  note: string | null
  withoutApproval: string | undefined
  dryRun: boolean
  /** Story 1118: a page of Main taken down or brought back in a change with no workspace. */
  asChange: boolean
  /** The command line's before 0.118.0, straight to Main: a page a workflow covers is refused, not sent. */
  ifCovered: 'send' | 'refuse'
  accept: string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const timeOf = (value: unknown): Date | null | 'invalid' => {
  if (value === undefined || value === null || value === '') return null
  const at = new Date(String(value))
  return Number.isNaN(at.getTime()) ? 'invalid' : at
}

/** Each language's times, as the back office's schedule dialog gives them. Pure. */
function schedulesOf(value: unknown): ScheduleEntry[] | null | 'invalid' {
  if (!Array.isArray(value) || value.length === 0) return null
  const out: ScheduleEntry[] = []
  for (const item of value as Array<Record<string, unknown>>) {
    const publishTime = timeOf(item?.publishAt)
    const unpublishTime = timeOf(item?.unpublishAt)
    if (publishTime === 'invalid' || unpublishTime === 'invalid') return 'invalid'
    out.push({
      culture: typeof item?.culture === 'string' && item.culture ? item.culture : null,
      publishTime,
      unpublishTime,
    })
  }
  return out
}

/** The request's body as what it asks, or why it cannot be read. Pure. */
export function publishingAsked(
  action: PublishingAction,
  body: Record<string, unknown>,
  now = Date.now(),
): PublishingAsked | string {
  const page = typeof body.page === 'string' && body.page ? body.page : null
  if (page && !UUID.test(page)) return 'Name the page by its key.'
  const values =
    body.values && typeof body.values === 'object' ? (body.values as Record<string, unknown>) : null
  if (action !== 'workspace' && !page && !values)
    return 'Name the page, or give a new one its values.'
  if (!page && values && action !== 'workspace' && !values.documentType)
    return 'A new page needs its type.'
  const publishAt = timeOf(body.publishAt)
  const unpublishAt = timeOf(body.unpublishAt)
  if (action === 'workspace' && unpublishAt)
    return 'A workspace is not taken down at a time: leave out unpublishAt.'
  if (publishAt === 'invalid' || unpublishAt === 'invalid')
    return 'Give the time as an ISO date and time.'
  for (const at of [publishAt, unpublishAt])
    if (at && at.getTime() <= now) return 'Pick a time in the future.'
  const schedules = schedulesOf(body.schedules)
  if (schedules === 'invalid') return 'Give the time as an ISO date and time.'
  if (action === 'schedule' && !publishAt && !unpublishAt && !schedules)
    return 'Say when, with publishAt or unpublishAt.'
  const asChange = body.asChange === true
  if (asChange && !((action === 'unpublish' || action === 'bring-back') && page && !values))
    return 'A change is made of taking a page down or bringing it back.'
  const into = body.into as Record<string, unknown> | undefined
  const workspace = typeof body.workspace === 'string' ? body.workspace : null
  if (action === 'workspace' && (!workspace || !UUID.test(workspace)))
    return 'Name the workspace to publish by its key.'
  const withoutApproval =
    typeof body.withoutApproval === 'string' ? body.withoutApproval : undefined
  if (action === 'workspace' && publishAt && withoutApproval !== undefined)
    return 'A workspace is published now without approval: leave out the time.'
  return {
    page: page ? normaliseUuid(page) : null,
    values,
    cultures: Array.isArray(body.cultures)
      ? body.cultures.filter((c): c is string => typeof c === 'string')
      : null,
    below: body.below === true,
    publishAt,
    unpublishAt,
    schedules: action === 'schedule' ? schedules : null,
    includeUnpublished:
      typeof body.includeUnpublished === 'boolean' ? body.includeUnpublished : null,
    into:
      typeof into?.key === 'string'
        ? { key: into.key }
        : typeof into?.name === 'string' && into.name.trim()
          ? { name: into.name.trim() }
          : null,
    workspace,
    send: body.send !== false,
    note: typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null,
    withoutApproval,
    dryRun: body.dryRun === true,
    asChange,
    ifCovered: body.ifCovered === 'refuse' ? 'refuse' : 'send',
    accept: Array.isArray(body.accept)
      ? body.accept.filter((a): a is string => typeof a === 'string')
      : [],
  }
}

const ref = (value: unknown): string | null => {
  const id = (value as { id?: unknown } | null | undefined)?.id
  return typeof id === 'string' && id ? id : null
}

/** A page's values as the editor sends them, an environment's (story 387) kept. Pure. */
export function inputOf(key: string, values: Record<string, unknown>): DocumentInput {
  const list = Array.isArray(values.values) ? (values.values as Record<string, unknown>[]) : []
  const variants = Array.isArray(values.variants)
    ? (values.variants as Record<string, unknown>[])
    : []
  const blueprint = ref(values.blueprint)
  return {
    key,
    contentTypeKey: ref(values.documentType) ?? '',
    componentKey: ref(values.template),
    parentKey: ref(values.parent),
    ...(blueprint ? { copyOf: blueprint } : {}),
    values: list.map(
      (v): DocumentValue => ({
        alias: String(v.alias ?? ''),
        culture: (v.culture as string | null) ?? null,
        segment: (v.segment as string | null) ?? null,
        ...(typeof v.environment === 'string' && v.environment
          ? { environment: v.environment }
          : {}),
        value: v.value,
      }),
    ),
    variants: variants.map((v) => ({
      culture: (v.culture as string | null) ?? null,
      segment: (v.segment as string | null) ?? null,
      name: String(v.name ?? ''),
    })),
  }
}

/** What the publishing request needs of the workspace routes it sits beside. */
export interface PublishingDeps {
  db: Db
  /** Where the request came from, for the audit log: the back office's or the command line's. */
  origin?: Omit<ActorOrigin, 'via'>
  /** With `toAsk`, the operations a change made to be asked for is made with (story 1211). */
  documents(workspace?: Workspace, toAsk?: boolean): DocumentOperations | undefined
  /** A workspace's Library operations: an item there is brought back as a page is. */
  elements(workspace: Workspace): ElementOperations | undefined
  workspaceOnly(): boolean
  withoutApprovalOn(): boolean
  /** Why this person may not work in workspaces here, if not. */
  workspacesRefusal(principal: Principal): string | undefined
  /**
   * The caller's own workspace by its key, or why it is not theirs to work in; `whole` takes one
   * approved or scheduled too, which is published as it is.
   */
  usable(key: string, principal: Principal, whole?: boolean): Promise<Workspace | string>
  open(name: string, principal: Principal): Promise<Workspace>
  discard(workspace: Workspace, principal: Principal): Promise<void>
  /** Story 1118: `work` done as one change with no workspace; none is left where it is refused. */
  asChange(
    name: string,
    principal: Principal,
    work: (workspace: Workspace) => Promise<PublishingAnswer>,
  ): Promise<{ value: PublishingAnswer; change?: Workspace }>
  /** The merge route's answer, as its status and body. */
  merge(
    workspace: Workspace,
    principal: Principal,
    asked: { accept: string[]; rehearse?: boolean },
  ): Promise<{ status: number; body: Record<string, unknown> }>
  /** Story 788: scheduled for a time, answered as the publish route does. */
  schedule(
    workspace: Workspace,
    principal: Principal,
    asked: { at: Date; accept: string[]; rehearse: boolean },
  ): Promise<{ status: number; body: Record<string, unknown> }>
  /** Story 716: why a page saved into this workspace from Main is refused: it changes it already. */
  alreadyChanges(workspace: Workspace, page: string): Promise<string | undefined>
  /** Whether a workflow covers the workspace, so it merges only by approval. */
  covered(workspace: Workspace): Promise<boolean>
  send(
    principal: Principal,
    workspace: Workspace,
    asked: { note: string | null; at: Date | null; check: boolean; accept: string[] },
  ): Promise<{ workflows: string[] }>
  mergeWithoutApproval(
    principal: Principal,
    workspace: Workspace,
    asked: { reason: string; accept: string[]; rehearse: boolean },
  ): Promise<{ changeId: string | null; warnings: string[] }>
  /** The workflows covering a workspace, by name. */
  workflowsOf(workspace: Workspace): Promise<string[]>
}

/** An error a dependency throws with a status and the reasons it was refused. */
interface Thrown {
  message: string
  status?: number
  items?: string[]
}

const refusedAnswer = (
  reasons: readonly string[],
  stage: 'check' | 'work' | 'publish',
  more: Partial<Extract<PublishingAnswer, { outcome: 'refused' }>> = {},
): PublishingAnswer => ({
  outcome: 'refused',
  reasons: reasons.filter(Boolean),
  keptIn: null,
  stage,
  ...more,
})

const languageAnswer = (refused: Refusal, dry: { dryRun?: true }): PublishingAnswer =>
  refusedAnswer([refused.reason], 'check', {
    ...dry,
    kind: refused.kind,
    ...(refused.languages ? { languages: refused.languages } : {}),
  })

const placeOf = (w: Workspace | null | undefined): Place | null =>
  w ? { key: w.key, name: w.name } : null

/** An operation's refusal as reasons, each property's own and each page's included. */
function reasonsOf(result: Refusal): {
  reasons: string[]
  errors?: PublishingErrors
  blocked?: Array<{ name: string; reasons: string[] }>
} {
  const blocked = (result as { blocked?: Array<{ name?: string; key: string; reasons: string[] }> })
    .blocked
  const errors = ((result as { errors?: PublishingErrors }).errors ?? []).map((e) => ({
    alias: e.alias,
    culture: e.culture ?? null,
    messages: e.messages,
  }))
  return {
    reasons: [
      result.reason,
      ...errors.map(
        (e) => `${e.alias}${e.culture ? ` (${e.culture})` : ''}: ${e.messages.join(' ')}`,
      ),
    ],
    ...(errors.length > 0 ? { errors } : {}),
    ...(blocked
      ? { blocked: blocked.map((b) => ({ name: b.name ?? b.key, reasons: b.reasons })) }
      : {}),
  }
}

type PublishingErrors = Array<{ alias: string; culture: string | null; messages: string[] }>

const verbsOf = (
  action: PublishingAction,
  saves: boolean,
): Array<'update' | 'publish' | 'unpublish'> =>
  action === 'unpublish'
    ? ['unpublish']
    : action === 'save-draft'
      ? ['update']
      : saves
        ? ['update', 'publish']
        : ['publish']

const doesOf = (action: PublishingAction): 'change' | 'publish' | 'unpublish' =>
  action === 'unpublish' ? 'unpublish' : action === 'save-draft' ? 'change' : 'publish'

/** Story 793: a page is brought back in a workspace alone. */
const BRING_BACK_IN_MAIN = 'A page is brought back in a workspace. In Main, publish it.'

const NO_PAGE = 'There is no such page.'
const LIVE_ALREADY = 'This page is live already.'
const NOT_LIVE = 'This page is not live.'
const NOT_YOURS = 'You may not do that to this page.'
const GONE_TO_BRING_BACK = 'It is not here any more. It was deleted, or what it was in was.'

const LIBRARY_TYPES = [
  ObjectTypes.Element,
  ObjectTypes.WorkspaceElement,
  ObjectTypes.ElementContainer,
]

export function createPublishing(deps: PublishingDeps) {
  const { db } = deps
  const nodes = new NodeRepository(db)

  /** Whether an item is in the recycle bin, and not only waiting to go there with the workspace. */
  const takenAway = async (node: NodeRow, workspace?: number) => {
    const docs = new DocumentRepository(db, workspace === undefined ? {} : { workspace })
    const { binned, binnedHere } = await docs.placeOf(node)
    return binned && !binnedHere
  }

  /** Whether they may open a page or Library item, where the place asked in has it. */
  const opens = async (principal: Principal, node: NodeRow, workspace?: number) => {
    const place = (await nodePlaces(db, [node], workspace)).get(node.id)
    const kind = LIBRARY_TYPES.some((type) => type === node.objectType) ? 'element' : 'document'
    return place !== undefined && mayChangeAt(principal, kind, place.chain, ['read'], place.trashed)
  }

  /** Why one in the recycle bin is left as it is, for whoever may open it (story 1150). */
  const inBinWords = async (principal: Principal, key: string, workspace?: number) => {
    const repo = new DocumentRepository(db, workspace === undefined ? {} : { workspace })
    const node = await repo.nodes.byKey(key)
    if (!node || node.gone || !(await opens(principal, node, workspace))) return undefined
    return inBinRefusal(repo, [node], async (top) => {
      const at = await repo.nodes.byKey(top)
      return at !== undefined && opens(principal, at, workspace)
    })
  }

  /** Whether they may open what a new page is to go under; the top is refused where it is made. */
  const opensParent = async (principal: Principal, asked: PublishingAsked, workspace?: number) => {
    const parent = asked.page === null ? ref(asked.values?.parent) : null
    if (parent === null) return true
    const [under] = (await targetsOf(normaliseUuid(parent), false, workspace)) ?? []
    return under !== undefined && (await opens(principal, under.node, workspace))
  }

  /** Why an action tried out is refused for want of a permission, as the action itself is. */
  const mayNotAt = async (
    ops: DocumentOperations | undefined,
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    pages: ReadonlyArray<{ key: string }>,
  ): Promise<boolean> => {
    if (!ops || !asked.dryRun) return false
    const actor = userActor(principal, deps.origin ?? {}, {})
    if (asked.page === null) {
      const parent = ref(asked.values?.parent) ?? 'root'
      return (
        !(await ops.permits(actor, 'create', parent)) ||
        (action === 'publish' && !(await ops.permits(actor, 'publish', parent)))
      )
    }
    for (const { key } of pages) {
      const saves = key === asked.page && asked.values !== null
      for (const verb of verbsOf(action, saves))
        if (!(await ops.permits(actor, verb === 'update' ? 'save' : verb, key))) return true
    }
    return false
  }

  /** Why saving and publishing a page, tried out, would be refused for what is in its fields. */
  const lacking = async (
    action: PublishingAction,
    asked: PublishingAsked,
    key: string,
  ): Promise<Refusal | undefined> => {
    if (!asked.dryRun || !asked.values || action !== 'publish' || asked.below) return undefined
    const docs = deps.documents()?.repository
    if (!docs) return undefined
    const input = inputOf(key, asked.values)
    const errors = await docs.validate(
      { ...input, contentTypeKey: (await docs.byKey(key))?.contentTypeKey ?? input.contentTypeKey },
      asked.cultures && asked.cultures.length > 0 ? asked.cultures : null,
    )
    if (errors.length === 0) return undefined
    return {
      ok: false,
      kind: 'validation',
      status: 400,
      reason: 'One or more properties did not pass validation',
      errors,
    }
  }

  /** The page and, with `below`, the pages under it, as the place they are in has them. */
  const targetsOf = async (key: string, below: boolean, workspaceId?: number) => {
    const node = await new NodeRepository(db, { workspace: workspaceId }).byKey(key)
    const page =
      node?.objectType === ObjectTypes.Document ||
      node?.objectType === ObjectTypes.WorkspaceDocument
    if (!node || !page || node.gone || (await takenAway(node, workspaceId))) return undefined
    // One a workspace made is only there.
    if (node.workspaceId && node.workspaceId !== workspaceId) return undefined
    const under = below ? await nodes.descendants(node, [ObjectTypes.Document], workspaceId) : []
    const named = below ? await nodes.namedIn(under, workspaceId) : []
    return [node, ...named].map((n) => ({
      key: normaliseUuid(n.key),
      name: n.text ?? n.key,
      node: n,
    }))
  }

  /** Each page's chain of keys, root first, for what the person may do there. */
  const chainOf = async (key: string): Promise<string[]> => {
    const node = await nodes.byKey(key)
    if (!node) return []
    const ids = node.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0)
    const rows = ids.length > 0 ? await nodes.byIds(ids) : []
    const byId = new Map(rows.map((r) => [r.id, normaliseUuid(r.key)]))
    return ids.flatMap((id) => (byId.has(id) ? [byId.get(id) as string] : []))
  }

  /** The action done with `ops`, as `actor`: the values saved first, then what it does. */
  async function work(
    ops: DocumentOperations,
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    key: string,
    exists: boolean,
    workspaceId: number | undefined,
    actorOptions: { withoutApproval?: boolean; reason?: string } = {},
  ): Promise<
    | { ok: true; key: string; saved: boolean; pages: PublishedPage[]; warnings: string[] }
    | { ok: false; saved: boolean; refusal: Refusal }
  > {
    const actor = userActor(principal, deps.origin ?? {}, actorOptions)
    const warnings: string[] = []
    let saved = false
    let done = false
    let pageKey = key
    const cultures = asked.cultures && asked.cultures.length > 0 ? asked.cultures : null
    const note = (result: { warnings?: string[] }) => warnings.push(...(result.warnings ?? []))
    if (asked.values) {
      const input = inputOf(key, asked.values)
      const once = action === 'publish' && !asked.below
      if (!exists) {
        const made = once
          ? await ops.createAndPublish(actor, input, cultures)
          : await ops.create(actor, input)
        if (!made.ok) return { ok: false, saved, refusal: made }
        note(made)
        pageKey = normaliseUuid(made.key)
        done = once
      } else {
        const docs = new DocumentRepository(db)
        const current = await (workspaceId === undefined
          ? docs
          : docs.inWorkspace(workspaceId)
        ).byKey(key)
        if (workspaceId === undefined && !once && action !== 'save-draft' && action !== 'unpublish')
          await askBeforeServing(db, key, { values: input.values })
        const whole = { ...input, contentTypeKey: current?.contentTypeKey ?? input.contentTypeKey }
        const result = once
          ? await ops.saveAndPublish(actor, key, whole, cultures, { overwrite: true })
          : await ops.save(actor, key, whole, { overwrite: true })
        if (!result.ok) return { ok: false, saved, refusal: result }
        note(result)
        done = once
      }
      saved = true
    }
    const targets =
      (await targetsOf(pageKey, asked.below && action !== 'save-draft', workspaceId)) ?? []
    let changed = new Set<string>(done || action === 'save-draft' ? [pageKey] : [])
    if (action === 'bring-back') {
      const result = await ops.bringBack(actor, pageKey, cultures)
      if (!result.ok) return { ok: false, saved, refusal: result }
      changed.add(pageKey)
    } else if (!done && action === 'publish' && asked.below && asked.includeUnpublished !== null) {
      const result = await ops.publishBranch(actor, pageKey, cultures, asked.includeUnpublished)
      if (!result.ok) return { ok: false, saved, refusal: result }
      changed = new Set(result.published.map(normaliseUuid))
      warnings.push(...result.failed.map((f) => f.reason))
    } else if (action === 'schedule' && asked.schedules) {
      const result = await ops.publish(actor, pageKey, { cultures, schedules: asked.schedules })
      if (!result.ok) return { ok: false, saved, refusal: result }
      changed.add(pageKey)
    } else if (!done && action === 'publish' && !asked.below) {
      const result = await ops.publish(actor, pageKey, { cultures })
      if (!result.ok) return { ok: false, saved, refusal: result }
      changed.add(pageKey)
    } else if (!done && (action === 'publish' || action === 'unpublish')) {
      const result =
        asked.below || action === 'publish'
          ? await ops.publishMany(
              actor,
              targets.map((t) => t.key),
              cultures,
              action,
            )
          : undefined
      if (result) {
        if (!result.ok) {
          const blocked = (result as { blocked?: Array<{ key: string; reasons: string[] }> })
            .blocked
          const named = blocked?.map((b) => ({
            ...b,
            name: targets.find((t) => t.key === normaliseUuid(b.key))?.name ?? b.key,
          }))
          return { ok: false, saved, refusal: { ...result, ...(named ? { blocked: named } : {}) } }
        }
        changed = new Set(result.changed.map(normaliseUuid))
      } else {
        const one = await ops.unpublish(actor, pageKey, cultures)
        if (!one.ok) return { ok: false, saved, refusal: one }
        changed.add(pageKey)
      }
    } else if (action === 'schedule') {
      const entries: ScheduleEntry[] = (cultures ?? [null]).map((culture) => ({
        culture,
        publishTime: asked.publishAt,
        unpublishTime: asked.unpublishAt,
      }))
      for (const target of targets) {
        const result = await ops.schedule(actor, target.key, entries)
        if (!result.ok) return { ok: false, saved, refusal: result }
        changed.add(target.key)
      }
    }
    return {
      ok: true,
      key: pageKey,
      saved: saved || changed.size > 0,
      warnings,
      pages: targets.map((t) => ({ key: t.key, name: t.name, changed: changed.has(t.key) })),
    }
  }

  /** Story 887: why what an action publishes or takes down is refused for its languages, before any of it. */
  async function languagesRefused(
    ops: DocumentOperations | undefined,
    principal: Principal,
    action: PublishingAction,
    asked: PublishingAsked,
    keys: readonly string[],
    dry: { dryRun?: true },
  ): Promise<PublishingAnswer | undefined> {
    if (action === 'save-draft' || action === 'workspace' || !ops) return undefined
    const refused = await ops.languagesRefused(
      userActor(principal, deps.origin ?? {}, {}),
      keys,
      action === 'unpublish' ? 'unpublish' : 'publish',
      asked.cultures,
      action === 'schedule' ? (asked.schedules ?? []) : [],
    )
    return refused && languageAnswer(refused, dry)
  }

  /** The workflow covering the work in Main, if one does. */
  const coveredBy = async (writes: CoveredWrite[]) => coveredInMain(db, writes)

  /** Story 1118: a page of Main taken down or brought back in a change of its own, named after it. */
  async function madeAsChange(
    principal: Principal,
    action: 'unpublish' | 'bring-back',
    asked: PublishingAsked & { page: string },
  ): Promise<PublishingAnswer> {
    const refusal = deps.workspacesRefusal(principal)
    if (refusal) return refusedAnswer([refusal], 'check')
    const binned = await inBinWords(principal, asked.page)
    if (binned) return refusedAnswer([binned], 'check', { kind: 'conflict' })
    const [page] = (await targetsOf(asked.page, false)) ?? []
    if (!page || !(await opens(principal, page.node)))
      return refusedAnswer([NO_PAGE], 'check', { kind: 'notFound' })
    const stands = (await new DocumentRepository(db).liveInMain([page.node.id])).get(page.node.id)
    const named = new Set(asked.cultures?.map((culture) => culture.toLowerCase()))
    const parts = stands?.cultures.filter(
      ({ culture }) => named.size === 0 || named.has(culture.toLowerCase()),
    )
    const live = action === 'unpublish'
    if (!(parts?.length ? parts : [{ live: stands?.live }]).some((part) => part.live === live))
      return refusedAnswer([live ? NOT_LIVE : LIVE_ALREADY], 'check', { kind: 'conflict' })
    const { value, change } = await deps.asChange(page.name, principal, (workspace) =>
      inWorkspace(principal, action, asked, workspace, true),
    )
    return value.outcome === 'done' && change
      ? { ...value, workspace: null, change: { key: change.key, name: change.name } }
      : value
  }

  async function pageAction(
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    callerWorkspace: string | null,
  ): Promise<PublishingAnswer> {
    const { page: ofMain } = asked
    if (asked.asChange && ofMain !== null && (action === 'unpublish' || action === 'bring-back'))
      return madeAsChange(principal, action, { ...asked, page: ofMain })
    const dry = asked.dryRun ? { dryRun: true as const } : {}
    // In the caller's workspace (or the one a draft is saved into), the work is held there.
    const intoKey =
      action === 'save-draft' && asked.into && 'key' in asked.into ? asked.into.key : null
    const held = intoKey ?? (callerWorkspace && callerWorkspace !== 'main' ? callerWorkspace : null)
    if (held) {
      const refusal = deps.workspacesRefusal(principal)
      if (refusal) return refusedAnswer([refusal], 'check', dry)
      const found = await deps.usable(held, principal)
      if (typeof found === 'string') return refusedAnswer([found], 'check', dry)
      const [page] = (intoKey && asked.page && (await targetsOf(asked.page, false, found.id))) || []
      const already =
        page && (await opens(principal, page.node, found.id))
          ? await deps.alreadyChanges(found, page.key)
          : undefined
      if (already) return refusedAnswer([already], 'check', { ...dry, kind: 'conflict' })
      return inWorkspace(principal, action, asked, found, false)
    }
    if (action === 'bring-back')
      return refusedAnswer([BRING_BACK_IN_MAIN], 'check', { ...dry, kind: 'conflict' })
    const key = asked.page ?? normaliseUuid(String(asked.values?.id ?? crypto.randomUUID()))
    const exists = asked.page !== null
    const binned = exists && (await inBinWords(principal, key))
    if (binned) return refusedAnswer([binned], 'check', { ...dry, kind: 'conflict' })
    const targets = exists ? await targetsOf(key, asked.below && action !== 'save-draft') : []
    const [first] = targets ?? []
    if (
      (exists && !(first && (await opens(principal, first.node)))) ||
      !(await opensParent(principal, asked))
    )
      return refusedAnswer([NO_PAGE], 'check', { ...dry, kind: 'notFound' })
    const pages = targets ?? []
    const name =
      pages[0]?.name ??
      (inputOf(key, asked.values ?? {}).variants.find((v) => v.name)?.name || 'New page')
    // No workspace is opened for someone who may not do it at all.
    for (const page of pages) {
      const verbs = verbsOf(action, page.key === key && asked.values !== null)
      if (!mayChangeAt(principal, 'document', await chainOf(page.key), verbs))
        return refusedAnswer([NOT_YOURS], 'check', { ...dry, kind: 'forbidden' })
    }
    if (!exists && (await mayNotAt(deps.documents(), principal, action, asked, [])))
      return refusedAnswer([NOT_YOURS], 'check', { ...dry, kind: 'forbidden' })
    const barred = await languagesRefused(
      deps.documents(),
      principal,
      action,
      asked,
      pages.map((p) => p.key),
      dry,
    )
    if (barred) return barred
    const writes: CoveredWrite[] = exists
      ? pages.map((p) => ({
          key: p.key,
          // A command line before 0.118.0, asked to go straight to Main, refuses a page any workflow covers, its take-down too.
          does: asked.ifCovered === 'refuse' ? ('publish' as const) : doesOf(action),
        }))
      : [
          {
            parentKey: ref(asked.values?.parent),
            contentTypeKey: ref(asked.values?.documentType) ?? '',
            name,
            does: 'make',
          },
        ]
    if (exists && asked.values && action !== 'unpublish' && action !== 'save-draft')
      writes.unshift({ key, does: 'change' })
    const covered = await coveredBy(writes)
    const workspaceOnly = deps.workspaceOnly()
    const named = (p: { key: string; name: string }) => ({ key: p.key, name: p.name })
    const listed: PublishedPage[] = pages.map((p) => ({ ...named(p), changed: false }))
    const intoMain = async (w: Workspace, takes: Place[]): Promise<PublishingAnswer> => {
      const merged = await deps.merge(w, principal, {
        accept: asked.below ? ['publishes-shared-draft'] : [],
      })
      if (merged.status >= 200 && merged.status < 300)
        return {
          outcome: 'done',
          route: 'to-main',
          name,
          pages: listed,
          workspace: placeOf(w),
          changeId: typeof merged.body.changeId === 'string' ? merged.body.changeId : null,
          takes,
          warnings: Array.isArray(merged.body.warnings) ? (merged.body.warnings as string[]) : [],
        }
      throw Object.assign(new Error(mergeWords(merged.body)), {
        status: merged.status,
        items: itemsOf(merged.body),
        merge: true,
      })
    }
    // Saved into a new workspace by name: held there, nothing merged.
    if (action === 'save-draft' && asked.into && 'name' in asked.into) {
      const into = asked.into.name
      return throughWorkspace(
        principal,
        action,
        asked,
        into,
        key,
        exists,
        listed,
        dry,
        async (w) => ({
          outcome: 'done',
          route: 'workspace',
          name,
          pages: listed,
          workspace: placeOf(w),
          changeId: null,
          takes: [],
          warnings: [],
        }),
      )
    }
    if (covered) {
      const said = { workflow: covered.workflow, page: covered.page }
      if (asked.ifCovered === 'refuse')
        return refusedAnswer([`${covered.workflow} covers "${covered.page}".`], 'check', {
          ...dry,
          covered: said,
        })
      if (asked.withoutApproval !== undefined) {
        const skip = await withoutApprovalInMain(
          db,
          principal,
          writes,
          deps.withoutApprovalOn(),
          asked.withoutApproval,
        )
        if ('refused' in skip && skip.refused) return refusedAnswer([skip.refused], 'check', dry)
        if (!workspaceOnly) {
          if (asked.dryRun)
            return {
              outcome: 'done',
              route: 'main',
              name,
              pages: listed,
              workspace: null,
              changeId: null,
              takes: [],
              warnings: [],
              ...dry,
            }
          return inMain(principal, action, asked, key, exists, name, {
            withoutApproval: true,
            reason: asked.withoutApproval,
          })
        }
        return throughWorkspace(
          principal,
          action,
          asked,
          name,
          key,
          exists,
          listed,
          dry,
          async (w) => {
            const done = await deps.mergeWithoutApproval(principal, w, {
              reason: asked.withoutApproval as string,
              accept: asked.below ? ['publishes-shared-draft'] : [],
              rehearse: false,
            })
            return {
              outcome: 'done',
              route: 'to-main',
              name,
              pages: listed,
              workspace: placeOf(w),
              changeId: done.changeId,
              takes: [],
              warnings: done.warnings,
            }
          },
        )
      }
      return throughWorkspace(
        principal,
        action,
        asked,
        name,
        key,
        exists,
        listed,
        dry,
        async (w) => {
          // The covered page below was a draft left out of the branch, so nothing here is covered.
          if (workspaceOnly && asked.includeUnpublished === false && !(await deps.covered(w)))
            return intoMain(w, (await draftsTaken(pages, action, asked)).pages)
          const { asPublished: _, ...kept } = w
          const workflows = await deps.workflowsOf(kept)
          const first = workflows[0] ?? covered.workflow
          if (asked.send)
            await deps.send(principal, kept, {
              note: asked.note,
              at: null,
              check: false,
              accept: [],
            })
          return {
            outcome: asked.send ? 'sent' : 'needs-approval',
            name,
            workflow: { name: first },
            workflows: workflows.length > 0 ? workflows : [covered.workflow],
            workspace: placeOf(w),
            pages: listed,
          }
        },
        { workflow: covered.workflow },
      )
    }
    const lacks = await lacking(action, asked, key)
    if (lacks) {
      const { reasons, errors } = reasonsOf(lacks)
      return refusedAnswer(reasons, 'work', {
        ...dry,
        kind: lacks.kind,
        ...(errors ? { errors } : {}),
      })
    }
    if (!workspaceOnly) {
      if (asked.dryRun)
        return {
          outcome: 'done',
          route: 'main',
          name,
          pages: listed,
          workspace: null,
          changeId: null,
          takes: [],
          warnings: [],
          ...dry,
        }
      return inMain(principal, action, asked, key, exists, name)
    }
    const takes = await draftsTaken(pages, action, asked)
    if (asked.dryRun && takes.refusal) return refusedAnswer([takes.refusal], 'publish', dry)
    return throughWorkspace(
      principal,
      action,
      asked,
      name,
      key,
      exists,
      listed,
      dry,
      (w) => intoMain(w, takes.pages),
      undefined,
      takes.pages,
    )
  }

  /** Main's drafts of the pages below that publishing them takes too; the page's own refuses. */
  async function draftsTaken(
    pages: ReadonlyArray<{ key: string; name: string }>,
    action: PublishingAction,
    asked: PublishingAsked,
  ): Promise<{ pages: Place[]; refusal?: string }> {
    if (action !== 'publish' && action !== 'schedule') return { pages: [] }
    const docs = new DocumentRepository(db)
    const out: Place[] = []
    for (const [n, page] of pages.entries()) {
      const doc = await docs.byKey(page.key)
      if (!doc?.edited) continue
      if (n === 0 && !asked.values)
        return {
          pages: out,
          refusal: `Publishing "${page.name}" also publishes changes made to it in Main that were not published.`,
        }
      if (n > 0) out.push({ key: page.key, name: page.name })
    }
    return { pages: out }
  }

  const itemsOf = (body: Record<string, unknown>): string[] =>
    [body.refusals, body.blockers, body.items].flatMap((l) =>
      Array.isArray(l) ? l.filter((s): s is string => typeof s === 'string') : [],
    )
  const mergeWords = (body: Record<string, unknown>): string => {
    const items = itemsOf(body)
    if (items.length > 0) return items.join(' ')
    return String(body.message ?? body.title ?? 'It could not be published.')
  }

  /** The work done in Main itself, where it may be changed directly. */
  async function inMain(
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    key: string,
    exists: boolean,
    name: string,
    actorOptions: { withoutApproval?: boolean; reason?: string } = {},
  ): Promise<PublishingAnswer> {
    const ops = deps.documents()
    if (!ops) return refusedAnswer(['Publishing is not available here.'], 'check')
    const done = await work(ops, principal, action, asked, key, exists, undefined, actorOptions)
    if (!done.ok) {
      const { reasons, errors, blocked } = reasonsOf(done.refusal)
      return refusedAnswer(reasons, 'work', {
        kind: done.refusal.kind,
        ...(errors ? { errors } : {}),
        ...(blocked ? { blocked } : {}),
      })
    }
    return {
      outcome: 'done',
      route: 'main',
      name,
      pages: done.pages,
      workspace: null,
      changeId: null,
      takes: [],
      warnings: done.warnings,
    }
  }

  /** Story 793: why a workspace's pages are not published in it, nor one made there taken down. */
  async function inWhole(
    action: PublishingAction,
    workspace: Workspace,
    pages: readonly string[],
  ): Promise<string | undefined> {
    if (action === 'publish') return LIVE_WITH_WORKSPACE
    if (action !== 'unpublish') return undefined
    const docs = new DocumentRepository(db).inWorkspace(workspace.id)
    for (const page of pages)
      if ((await docs.workspaceLiveness(page))?.made) return MADE_IN_WORKSPACE
    return undefined
  }

  /** Story 793: a Library item taken down, live again when the workspace is published. */
  async function itemBroughtBack(
    principal: Principal,
    asked: PublishingAsked,
    workspace: Workspace,
    item: { key: string; name: string },
    node: NodeRow,
  ): Promise<PublishingAnswer> {
    const dry = asked.dryRun ? { dryRun: true as const } : {}
    if (!(await opens(principal, node, workspace.id)))
      return refusedAnswer([GONE_TO_BRING_BACK], 'check', { ...dry, kind: 'notFound' })
    if (!mayChangeAt(principal, 'element', await chainOf(item.key), ['publish']))
      return refusedAnswer(['You may not do that to this item.'], 'check', {
        ...dry,
        kind: 'forbidden',
      })
    const binned = await inBinWords(principal, item.key, workspace.id)
    if (binned) return refusedAnswer([binned], 'check', { ...dry, kind: 'conflict' })
    const ops = deps.elements(workspace)
    if (!ops) return refusedAnswer(['Publishing is not available here.'], 'check')
    const actor = userActor(principal, deps.origin ?? {}, {})
    const cultures = asked.cultures && asked.cultures.length > 0 ? asked.cultures : null
    const barred = await ops.languagesRefused(actor, item.key, 'publish', cultures)
    if (barred) return languageAnswer(barred, dry)
    if (!asked.dryRun) {
      const back = await ops.bringBack(actor, item.key, cultures)
      if (!back.ok) return refusedAnswer([back.reason], 'work', { kind: back.kind })
    }
    return {
      outcome: 'done',
      route: 'workspace',
      name: item.name,
      pages: [{ ...item, changed: !asked.dryRun }],
      workspace: placeOf(workspace),
      changeId: null,
      takes: [],
      warnings: [],
      ...dry,
    }
  }

  /** The work done in a workspace the caller already works in, held there. */
  async function inWorkspace(
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    workspace: Workspace,
    _opened: boolean,
  ): Promise<PublishingAnswer> {
    const dry = asked.dryRun ? { dryRun: true as const } : {}
    const key = asked.page ?? normaliseUuid(String(asked.values?.id ?? crypto.randomUUID()))
    const exists = asked.page !== null
    if (action === 'bring-back') {
      const node = await new NodeRepository(db, { workspace: workspace.id }).byKey(key)
      if (
        node &&
        !node.gone &&
        (node.objectType === ObjectTypes.Element ||
          node.objectType === ObjectTypes.WorkspaceElement)
      )
        return itemBroughtBack(principal, asked, workspace, { key, name: node.text ?? key }, node)
      if (!node || node.gone || !(await opens(principal, node, workspace.id)))
        return refusedAnswer([GONE_TO_BRING_BACK], 'check', { ...dry, kind: 'notFound' })
    }
    const binned = exists && (await inBinWords(principal, key, workspace.id))
    if (binned) return refusedAnswer([binned], 'check', { ...dry, kind: 'conflict' })
    const pages = exists
      ? await targetsOf(key, asked.below && action !== 'save-draft', workspace.id)
      : []
    const [first] = pages ?? []
    if (
      (exists && !(first && (await opens(principal, first.node, workspace.id)))) ||
      !(await opensParent(principal, asked, workspace.id))
    )
      return refusedAnswer([NO_PAGE], 'check', { ...dry, kind: 'notFound' })
    const refusal = await inWhole(action, workspace, pages?.map((p) => p.key) ?? [])
    if (refusal) return refusedAnswer([refusal], 'check', { ...dry, kind: 'conflict' })
    if (action === 'schedule' && (asked.publishAt || asked.unpublishAt))
      return refusedAnswer([SCHEDULE_THE_WORKSPACE], 'check', { ...dry, kind: 'conflict' })
    const ops = deps.documents(workspace, asked.asChange)
    if (await mayNotAt(ops, principal, action, asked, pages ?? []))
      return refusedAnswer([NOT_YOURS], 'check', { ...dry, kind: 'forbidden' })
    const barred = await languagesRefused(
      ops,
      principal,
      action,
      asked,
      (pages ?? []).map((p) => p.key),
      dry,
    )
    if (barred) return barred
    const name =
      pages?.[0]?.name ??
      (inputOf(key, asked.values ?? {}).variants.find((v) => v.name)?.name || 'New page')
    if (asked.dryRun)
      return {
        outcome: 'done',
        route: 'workspace',
        name,
        pages: (pages ?? []).map((p) => ({ key: p.key, name: p.name, changed: false })),
        workspace: placeOf(workspace),
        changeId: null,
        takes: [],
        warnings: [],
        ...dry,
      }
    if (!ops) return refusedAnswer(['Publishing is not available here.'], 'check')
    const done = await work(ops, principal, action, asked, key, exists, workspace.id)
    if (!done.ok) {
      const { reasons, errors, blocked } = reasonsOf(done.refusal)
      return refusedAnswer(reasons, 'work', {
        kind: done.refusal.kind,
        keptIn: done.saved ? placeOf(workspace) : null,
        ...(errors ? { errors } : {}),
        ...(blocked ? { blocked } : {}),
      })
    }
    return {
      outcome: 'done',
      route: 'workspace',
      name,
      pages: done.pages,
      workspace: placeOf(workspace),
      changeId: null,
      takes: [],
      warnings: done.warnings,
    }
  }

  /**
   * A workspace named `name` opened, the work done there and `then` asked of it. One that
   * holds nothing, refused or failed, is discarded; one that holds the work is kept and named.
   */
  async function throughWorkspace(
    principal: Principal,
    action: Exclude<PublishingAction, 'workspace'>,
    asked: PublishingAsked,
    name: string,
    key: string,
    exists: boolean,
    listed: PublishedPage[],
    dry: { dryRun?: true },
    then: (workspace: Workspace) => Promise<PublishingAnswer>,
    covered?: { workflow: string },
    takes: Place[] = [],
  ): Promise<PublishingAnswer> {
    const refusal = deps.workspacesRefusal(principal)
    if (refusal) return refusedAnswer([refusal], 'check', dry)
    if (asked.dryRun) {
      if (covered)
        return {
          outcome: asked.send ? 'sent' : 'needs-approval',
          name,
          workflow: { name: covered.workflow },
          workflows: [covered.workflow],
          workspace: null,
          pages: listed,
          ...dry,
        }
      return {
        outcome: 'done',
        route: action === 'save-draft' && asked.into ? 'workspace' : 'to-main',
        name,
        pages: listed,
        workspace: null,
        changeId: null,
        takes,
        warnings: [],
        ...dry,
      }
    }
    const opened = await deps.open(name, principal)
    // Story 793: merged at once, only what this publishes goes live; kept, it is published whole.
    const workspace: Workspace = { ...opened, asPublished: true }
    let holds = false
    try {
      const ops = deps.documents(workspace)
      if (!ops) throw new Error('Publishing is not available here.')
      const done = await work(ops, principal, action, asked, key, exists, workspace.id)
      holds = done.saved
      if (!done.ok) {
        const { reasons, errors, blocked } = reasonsOf(done.refusal)
        return refusedAnswer(reasons, 'work', {
          kind: done.refusal.kind,
          keptIn: holds ? placeOf(workspace) : null,
          ...(errors ? { errors } : {}),
          ...(blocked ? { blocked } : {}),
        })
      }
      listed.splice(0, listed.length, ...done.pages)
      const answer = await then(workspace)
      if (answer.outcome === 'done') answer.warnings = [...done.warnings, ...answer.warnings]
      return answer
    } catch (error) {
      const thrown = error as Thrown & { merge?: boolean }
      // Story 789: asked first, so nothing is written until they say to go ahead.
      if (error instanceof InTheWayError) holds = false
      if (!holds) throw error
      // Not theirs to merge: nothing stays written, as with the merge route's own refusal.
      if (thrown.merge && (thrown.status === 400 || thrown.status === 403)) {
        holds = false
        return refusedAnswer([thrown.message], 'publish', { kind: 'forbidden' })
      }
      if (typeof thrown.status !== 'number') throw error
      return refusedAnswer(
        thrown.items && thrown.items.length > 0 && !thrown.merge
          ? [thrown.message, ...thrown.items]
          : [thrown.message],
        'publish',
        { keptIn: placeOf(workspace) },
      )
    } finally {
      if (!holds) await asServer(() => deps.discard(workspace, principal)).catch(() => {})
    }
  }

  /** A whole workspace merged now, or (story 788) scheduled. */
  async function mergeAction(
    principal: Principal,
    asked: PublishingAsked,
  ): Promise<PublishingAnswer> {
    const dry = asked.dryRun ? { dryRun: true as const } : {}
    const refusal = deps.workspacesRefusal(principal)
    if (refusal) return refusedAnswer([refusal], 'check', dry)
    const found = await deps.usable(asked.workspace as string, principal, true)
    if (typeof found === 'string') return refusedAnswer([found], 'check', dry)
    const kept = placeOf(found)
    const failed = (error: unknown): PublishingAnswer => {
      const thrown = error as Thrown
      if (typeof thrown.status !== 'number') throw error
      return refusedAnswer([thrown.message, ...(thrown.items ?? [])], 'publish', {
        ...dry,
        keptIn: kept,
      })
    }
    if (!found.approvedAt && (await deps.covered(found))) {
      const workflows = await deps.workflowsOf(found)
      if (asked.withoutApproval !== undefined) {
        try {
          const done = await deps.mergeWithoutApproval(principal, found, {
            reason: asked.withoutApproval,
            accept: asked.accept,
            rehearse: asked.dryRun,
          })
          return {
            outcome: 'done',
            route: 'to-main',
            name: found.name,
            pages: [],
            workspace: kept,
            changeId: done.changeId,
            takes: [],
            warnings: done.warnings,
            ...dry,
          }
        } catch (error) {
          return failed(error)
        }
      }
      try {
        if (asked.send || asked.dryRun)
          await deps.send(principal, found, {
            note: asked.note,
            at: asked.publishAt,
            check: asked.dryRun,
            accept: asked.accept,
          })
      } catch (error) {
        return failed(error)
      }
      return {
        outcome: asked.send ? 'sent' : 'needs-approval',
        name: found.name,
        workflow: { name: workflows[0] ?? '' },
        workflows,
        workspace: kept,
        pages: [],
        ...dry,
      }
    }
    if (asked.publishAt) {
      const scheduled = await deps.schedule(found, principal, {
        at: asked.publishAt,
        accept: asked.accept,
        rehearse: asked.dryRun,
      })
      if (scheduled.status >= 200 && scheduled.status < 300)
        return {
          outcome: 'scheduled',
          name: found.name,
          at: asked.publishAt.toISOString(),
          workspace: kept,
          pages: [],
          warnings: Array.isArray(scheduled.body.warnings)
            ? (scheduled.body.warnings as string[])
            : [],
          ...dry,
        }
      return refusedAnswer([mergeWords(scheduled.body)], 'publish', { ...dry, keptIn: kept })
    }
    const merged = await deps.merge(found, principal, {
      accept: asked.accept,
      rehearse: asked.dryRun,
    })
    if (merged.status >= 200 && merged.status < 300)
      return {
        outcome: 'done',
        route: 'to-main',
        name: found.name,
        pages: [],
        workspace: kept,
        changeId: typeof merged.body.changeId === 'string' ? merged.body.changeId : null,
        takes: [],
        warnings: Array.isArray(merged.body.warnings) ? (merged.body.warnings as string[]) : [],
        ...dry,
      }
    return refusedAnswer([mergeWords(merged.body)], 'publish', { ...dry, keptIn: kept })
  }

  return {
    /** Answers one action, or a 400 where the request cannot be read. */
    async handle(
      principal: Principal,
      action: string,
      body: Record<string, unknown>,
      callerWorkspace: string | null,
    ): Promise<Response> {
      if (action === 'merge')
        return Response.json({ message: 'This is now publishing/workspace.' }, { status: 410 })
      if (!(PUBLISHING_ACTIONS as readonly string[]).includes(action))
        return Response.json({ message: 'There is no such action.' }, { status: 404 })
      const asked = publishingAsked(action as PublishingAction, body)
      if (typeof asked === 'string') return Response.json({ message: asked }, { status: 400 })
      const run = () =>
        action === 'workspace'
          ? mergeAction(principal, asked)
          : pageAction(
              principal,
              action as Exclude<PublishingAction, 'workspace'>,
              asked,
              callerWorkspace,
            )
      return Response.json(
        await (asked.accept.includes(ACCEPT_SCHEDULED) ? goingAhead(run) : run()),
      )
    },
  }
}
