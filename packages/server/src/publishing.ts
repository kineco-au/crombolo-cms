/**
 * Story 785: one request for each publishing action, the same for the back office, the command
 * line and a site's own back-office code (`@crombolo/crombolo/publishing`). A page is worked on in
 * the caller's workspace, in one opened for it, or as a change with no workspace; Main is changed
 * by publishing a workspace. docs/workspaces.md, "One request for each publishing action".
 */

import type { Principal } from '@crombolo/api-management/domain'
import { mayChangeAt } from '@crombolo/api-management/domain'
import {
  type ActorOrigin,
  type DocumentInput,
  type DocumentOperations,
  type ElementOperations,
  inBinRefusal,
  LIVE_WITH_WORKSPACE,
  MADE_IN_WORKSPACE,
  MAIN_MERGE_ONLY_WORDS,
  PAGE_HAS_NO_TIME,
  type Refusal,
  userActor,
} from '@crombolo/content'
import { type DocumentValue, normaliseUuid, ObjectTypes, storedUuid } from '@crombolo/core'
import {
  asServer,
  type Db,
  DocumentRepository,
  goingAhead,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  type Workspace,
} from '@crombolo/data'
import { HIDDEN_PAGE, openableNodes } from './openable.ts'
import { ACCEPT_SCHEDULED } from './scheduled-in-main.ts'

export const PUBLISHING_ACTIONS = [
  'save-draft',
  'publish',
  'unpublish',
  'bring-back',
  'workspace',
] as const
export type PublishingAction = (typeof PUBLISHING_ACTIONS)[number]
type PageAction = Exclude<PublishingAction, 'workspace'>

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

/** Where the work went: a workspace, or Main as one was published. */
export type PublishingRoute = 'workspace' | 'to-main'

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
  /** When a workspace is published. */
  publishAt: Date | null
  into: { key: string } | { name: string } | null
  workspace: string | null
  send: boolean
  note: string | null
  withoutApproval: string | undefined
  dryRun: boolean
  /** Story 1118: a page of Main taken down or brought back in a change with no workspace. */
  asChange: boolean
  accept: string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const timeOf = (value: unknown): Date | null | 'invalid' => {
  if (value === undefined || value === null || value === '') return null
  const at = new Date(String(value))
  return Number.isNaN(at.getTime()) ? 'invalid' : at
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
  const blueprint = ref(values?.blueprint)
  if (blueprint && !storedUuid(blueprint)) return 'Name the blueprint by its key.'
  const publishAt = timeOf(body.publishAt)
  if (action === 'workspace' && body.unpublishAt)
    return 'A workspace is not taken down at a time: leave out unpublishAt.'
  if (publishAt === 'invalid') return 'Give the time as an ISO date and time.'
  if (publishAt && publishAt.getTime() <= now) return 'Pick a time in the future.'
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
    ...(blueprint ? { copyOf: storedUuid(blueprint) ?? blueprint } : {}),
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

/** What an action asks to be allowed of a page. */
const verbOf = (action: PageAction): 'save' | 'publish' | 'unpublish' =>
  action === 'save-draft' ? 'save' : action === 'unpublish' ? 'unpublish' : 'publish'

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
    const [under] = (await targetsOf(principal, normaliseUuid(parent), false, workspace)) ?? []
    return under !== undefined && (await opens(principal, under.node, workspace))
  }

  /** Why an action tried out is refused for want of a permission, as the action itself is. */
  const mayNotAt = async (
    ops: DocumentOperations | undefined,
    principal: Principal,
    action: PageAction,
    asked: PublishingAsked,
    pages: ReadonlyArray<{ key: string }>,
  ): Promise<boolean> => {
    if (!ops || !asked.dryRun) return false
    const actor = userActor(principal, deps.origin ?? {}, {})
    if (asked.page === null) {
      const parent = ref(asked.values?.parent) ?? 'root'
      return !(await ops.permits(actor, 'create', parent))
    }
    for (const { key } of pages) if (!(await ops.permits(actor, verbOf(action), key))) return true
    return false
  }

  /**
   * The page and, with `below`, the pages under it, as the place they are in has them. One this
   * person may not open isn't named (story 1272).
   */
  const targetsOf = async (
    principal: Principal,
    key: string,
    below: boolean,
    workspaceId?: number,
  ) => {
    const node = await new NodeRepository(db, { workspace: workspaceId }).byKey(key)
    const page =
      node?.objectType === ObjectTypes.Document ||
      node?.objectType === ObjectTypes.WorkspaceDocument
    if (!node || !page || node.gone || (await takenAway(node, workspaceId))) return undefined
    // One a workspace made is only there.
    if (node.workspaceId && node.workspaceId !== workspaceId) return undefined
    const docs = new DocumentRepository(
      db,
      workspaceId === undefined ? {} : { workspace: workspaceId },
    )
    const under = below ? await docs.branchHere(key) : []
    const named = below ? await nodes.namedIn(under, workspaceId) : []
    const targets = [node, ...named]
    const open = await openableNodes(db, principal, targets, workspaceId, { anySection: true })
    return targets.map((n) => ({
      key: normaliseUuid(n.key),
      name: open.has(n.id) ? (n.text ?? n.key) : HIDDEN_PAGE,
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

  /** The action done in a workspace: the values saved first, then what it does. */
  async function work(
    ops: DocumentOperations,
    principal: Principal,
    action: PageAction,
    asked: PublishingAsked,
    key: string,
    exists: boolean,
    workspaceId: number,
  ): Promise<
    | { ok: true; key: string; saved: boolean; pages: PublishedPage[]; warnings: string[] }
    | { ok: false; saved: boolean; refusal: Refusal }
  > {
    const actor = userActor(principal, deps.origin ?? {}, {})
    const warnings: string[] = []
    let saved = false
    let pageKey = key
    const cultures = asked.cultures && asked.cultures.length > 0 ? asked.cultures : null
    if (asked.values) {
      const input = inputOf(key, asked.values)
      if (!exists) {
        const made = await ops.create(actor, input)
        if (!made.ok) return { ok: false, saved, refusal: made }
        warnings.push(...(made.warnings ?? []))
        pageKey = normaliseUuid(made.key)
      } else {
        const current = await new DocumentRepository(db).inWorkspace(workspaceId).byKey(key)
        const whole = { ...input, contentTypeKey: current?.contentTypeKey ?? input.contentTypeKey }
        const result = await ops.save(actor, key, whole, { overwrite: true })
        if (!result.ok) return { ok: false, saved, refusal: result }
        warnings.push(...(result.warnings ?? []))
      }
      saved = true
    }
    const targets =
      (await targetsOf(principal, pageKey, asked.below && action !== 'save-draft', workspaceId)) ??
      []
    let changed = new Set<string>([pageKey])
    if (action === 'bring-back') {
      const result = await ops.bringBack(actor, pageKey, cultures)
      if (!result.ok) return { ok: false, saved, refusal: result }
    } else if (action === 'unpublish' && asked.below) {
      const result = await ops.publishMany(
        actor,
        targets.map((t) => t.key),
        cultures,
        action,
      )
      if (!result.ok) {
        const blocked = (result as { blocked?: Array<{ key: string; reasons: string[] }> }).blocked
        const named = blocked?.map((b) => ({
          ...b,
          name: targets.find((t) => t.key === normaliseUuid(b.key))?.name ?? b.key,
        }))
        return { ok: false, saved, refusal: { ...result, ...(named ? { blocked: named } : {}) } }
      }
      changed = new Set(result.changed.map(normaliseUuid))
    } else if (action === 'unpublish') {
      const result = await ops.unpublish(actor, pageKey, cultures)
      if (!result.ok) return { ok: false, saved, refusal: result }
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
    )
    return refused && languageAnswer(refused, dry)
  }

  /** A new page tried out whose blueprint is gone is refused as its save would be (story 1144). */
  async function startless(
    ops: DocumentOperations | undefined,
    asked: PublishingAsked,
    key: string,
  ): Promise<PublishingAnswer | undefined> {
    if (!ops || !asked.dryRun || !asked.values || asked.page !== null) return undefined
    const gone = await ops.blueprintGone(inputOf(key, asked.values))
    return gone && refusedAnswer(reasonsOf(gone).reasons, 'work', { dryRun: true, kind: gone.kind })
  }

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
    const [page] = (await targetsOf(principal, asked.page, false)) ?? []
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
      inWorkspace(principal, action, asked, workspace),
    )
    return value.outcome === 'done' && change
      ? { ...value, workspace: null, change: { key: change.key, name: change.name } }
      : value
  }

  async function pageAction(
    principal: Principal,
    action: PageAction,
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
      const [page] =
        (intoKey && asked.page && (await targetsOf(principal, asked.page, false, found.id))) || []
      const already =
        page && (await opens(principal, page.node, found.id))
          ? await deps.alreadyChanges(found, page.key)
          : undefined
      if (already) return refusedAnswer([already], 'check', { ...dry, kind: 'conflict' })
      return inWorkspace(principal, action, asked, found)
    }
    const { into } = asked
    if (action !== 'save-draft' || !into || !('name' in into))
      return refusedAnswer([MAIN_MERGE_ONLY_WORDS], 'check', { ...dry, kind: 'conflict' })
    return savedInNew(principal, asked, into.name)
  }

  /** A draft saved into a workspace opened for it by this name, which is kept where it holds it. */
  async function savedInNew(
    principal: Principal,
    asked: PublishingAsked,
    into: string,
  ): Promise<PublishingAnswer> {
    const dry = asked.dryRun ? { dryRun: true as const } : {}
    const key = asked.page ?? normaliseUuid(String(asked.values?.id ?? crypto.randomUUID()))
    const exists = asked.page !== null
    const binned = exists && (await inBinWords(principal, key))
    if (binned) return refusedAnswer([binned], 'check', { ...dry, kind: 'conflict' })
    const [page] = (exists && (await targetsOf(principal, key, false))) || []
    if (
      (exists && !(page && (await opens(principal, page.node)))) ||
      !(await opensParent(principal, asked))
    )
      return refusedAnswer([NO_PAGE], 'check', { ...dry, kind: 'notFound' })
    const name =
      page?.name ??
      (inputOf(key, asked.values ?? {}).variants.find((v) => v.name)?.name || 'New page')
    // No workspace is opened for someone who may not do it at all.
    const barred = page
      ? !mayChangeAt(principal, 'document', await chainOf(page.key), ['update'])
      : await mayNotAt(deps.documents(), principal, 'save-draft', asked, [])
    if (barred) return refusedAnswer([NOT_YOURS], 'check', { ...dry, kind: 'forbidden' })
    const gone = await startless(deps.documents(), asked, key)
    if (gone) return gone
    const refusal = deps.workspacesRefusal(principal)
    if (refusal) return refusedAnswer([refusal], 'check', dry)
    const saved = (workspace: Workspace | null, pages: PublishedPage[], warnings: string[]) => ({
      outcome: 'done' as const,
      route: 'workspace' as const,
      name,
      pages,
      workspace: placeOf(workspace),
      changeId: null,
      takes: [],
      warnings,
      ...dry,
    })
    if (asked.dryRun)
      return saved(null, page ? [{ key: page.key, name: page.name, changed: false }] : [], [])
    const workspace = await deps.open(into, principal)
    let holds = false
    try {
      const ops = deps.documents(workspace)
      if (!ops) throw new Error('Publishing is not available here.')
      const done = await work(ops, principal, 'save-draft', asked, key, exists, workspace.id)
      holds = done.saved
      if (done.ok) return saved(workspace, done.pages, done.warnings)
      const { reasons, errors, blocked } = reasonsOf(done.refusal)
      return refusedAnswer(reasons, 'work', {
        kind: done.refusal.kind,
        keptIn: holds ? placeOf(workspace) : null,
        ...(errors ? { errors } : {}),
        ...(blocked ? { blocked } : {}),
      })
    } finally {
      if (!holds) await asServer(() => deps.discard(workspace, principal)).catch(() => {})
    }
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
    action: PageAction,
    asked: PublishingAsked,
    workspace: Workspace,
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
      ? await targetsOf(principal, key, asked.below && action !== 'save-draft', workspace.id)
      : []
    const [first] = pages ?? []
    if (
      (exists && !(first && (await opens(principal, first.node, workspace.id)))) ||
      !(await opensParent(principal, asked, workspace.id))
    )
      return refusedAnswer([NO_PAGE], 'check', { ...dry, kind: 'notFound' })
    const refusal = await inWhole(action, workspace, pages?.map((p) => p.key) ?? [])
    if (refusal) return refusedAnswer([refusal], 'check', { ...dry, kind: 'conflict' })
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
    const gone = await startless(ops, asked, key)
    if (gone) return gone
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
      if (
        action === 'schedule' ||
        (action !== 'workspace' && (body.publishAt || body.unpublishAt || body.schedules))
      )
        return Response.json({ message: PAGE_HAS_NO_TIME }, { status: 409 })
      if (!(PUBLISHING_ACTIONS as readonly string[]).includes(action))
        return Response.json({ message: 'There is no such action.' }, { status: 404 })
      const asked = publishingAsked(action as PublishingAction, body)
      if (typeof asked === 'string') return Response.json({ message: asked }, { status: 400 })
      const run = () =>
        action === 'workspace'
          ? mergeAction(principal, asked)
          : pageAction(principal, action as PageAction, asked, callerWorkspace)
      return Response.json(
        await (asked.accept.includes(ACCEPT_SCHEDULED) ? goingAhead(run) : run()),
      )
    },
  }
}
