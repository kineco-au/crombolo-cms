/**
 * Story 684: a write to Main of something a workflow's kind covers (media, the Library, types
 * and code, settings) is made in a workspace, as a covered page's is (story 669). One rule,
 * asked by the media and Library operations and by every route that writes a file of these
 * kinds in Main. There is no publisher's skip for a kind (671); an administrator may still go
 * ahead with a reason (672), on the record and told to the approvers. docs/workflows.md,
 * "Kinds in Main".
 */
import {
  type CoveredBy,
  coveredBy,
  coveredWords,
  type KindDoing,
  type KindGateAnswer,
  type MediaActor,
  type Refusal,
} from '@crombolo/content'
import {
  coveredProblem,
  problemResponse,
  type SchemaWorkflow,
  WORKFLOW_KIND_WORDS,
  type WorkflowKind,
} from '@crombolo/core'
import { type Db, NodeRepository, readWorkflows } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { isMemberTypeKey, isWorkflowKey } from './definition-tree.ts'
import {
  mayDraftInMain,
  type TellOptions,
  tellApprovers,
  WITHOUT_APPROVAL_WORDS,
  withoutApprovalRefused,
} from './without-approval.ts'
import { SKIP_WORDS, workflowKindOfFile } from './workspace-requests.ts'

/** One item a write to Main touches, of a kind. */
export interface KindItem {
  kind: WorkflowKind
  key: string | null
  name?: string
  does: KindDoing
  /** Story 720: a save that keeps a draft: a Library item's, which has one. */
  draft?: boolean
  /** Story 906: it only arranges things, as a folder or a move in a tree does: Main takes it. */
  arranges?: boolean
  /** Story 906: a member type's, which no workspace holds (story 540), so Main alone may take it. */
  mainOnly?: boolean
}

/** The writes an administrator may make past a kind's workflows: making and changing, as a page's. */
const OVERRIDABLE: ReadonlySet<KindDoing> = new Set(['make', 'change'])

/** The workflows naming a kind, in the order the site keeps them. Pure. */
export const workflowsCovering = (
  all: readonly SchemaWorkflow[],
  kind: WorkflowKind,
): SchemaWorkflow[] => all.filter((w) => (w.appliesTo.kinds ?? []).includes(kind))

/** The base name of a file's path. Pure. */
const baseName = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? path

/**
 * A file's write as a kind reads it, or undefined for a file of no kind and for a workflow,
 * which is set in Main (story 674). Pure.
 */
export function fileItem(path: string, does: KindDoing): KindItem | undefined {
  if (isWorkflowKey(path)) return undefined
  const kind = workflowKindOfFile(path)
  return kind
    ? {
        kind,
        key: path,
        name: baseName(path),
        does,
        ...(isMemberTypeKey(path) ? { mainOnly: true } : {}),
      }
    : undefined
}

/** What the rule answers: nothing covers it, refused, or let past its workflows. */
export type KindVerdict =
  | undefined
  | { refusal: Refusal & { covered: CoveredBy } }
  | { passed: { workflows: SchemaWorkflow[]; reason: string; item: KindItem } }

/** The name an item is shown by: its own, or its node's, or its key. */
async function nameOf(db: Db, item: KindItem): Promise<string> {
  if (item.name) return item.name
  if (item.key && (item.kind === 'media' || item.kind === 'library')) {
    const node = await new NodeRepository(db).byKey(item.key).catch(() => undefined)
    if (node?.text) return node.text
  }
  return item.key && !UUID.test(item.key) ? item.key : WORKFLOW_KIND_WORDS[item.kind]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Where Main takes changes only from a workspace, a write of any kind is refused, nothing let past. */
async function mergeOnlyRefusal(db: Db, item: KindItem): Promise<KindVerdict> {
  const covered: CoveredBy = {
    workspaceOnly: true,
    page: await nameOf(db, item),
    key: item.key,
    kind: item.kind,
  }
  return {
    refusal: {
      ok: false,
      kind: 'covered',
      status: 409,
      reason: coveredWords(covered),
      covered,
    },
  }
}

/**
 * Story 684: whether these writes to Main may go ahead. People, the command line and API
 * clients are asked, administrators included; the site itself and a member are not. Where a
 * workflow names an item's kind the write is refused, naming it, unless an administrator gives
 * a reason, on a site that allows it, for making or changing it. Story 906: what only arranges
 * things is let through, and a member type, held by a workflow alone, takes a reason for any act.
 */
export async function kindCoveredInMain(
  db: Db,
  actor: MediaActor,
  written: readonly KindItem[],
  options: { on: boolean; workspaceOnly?: boolean; workflows?: readonly SchemaWorkflow[] },
): Promise<KindVerdict> {
  if (actor.kind !== 'user' && actor.kind !== 'operator') return undefined
  const items = written.filter((item) => !item.arranges)
  if (items.length === 0) return undefined
  const elsewhere = items.find((item) => !item.mainOnly)
  if (options.workspaceOnly && elsewhere) return mergeOnlyRefusal(db, elsewhere)
  const all = options.workflows ?? (await readWorkflows(db)).map((s) => s.workflow)
  if (all.length === 0) return undefined
  const covering = new Map<string, SchemaWorkflow>()
  let first: { item: KindItem; workflow: SchemaWorkflow } | undefined
  for (const item of items)
    for (const workflow of workflowsCovering(all, item.kind)) {
      covering.set(workflow.key ?? workflow.alias, workflow)
      first ??= { item, workflow }
    }
  if (!first) return undefined
  const by: CoveredBy = {
    workflow: first.workflow.name,
    page: await nameOf(db, first.item),
    key: first.item.key,
    kind: first.item.kind,
    ...(elsewhere ? {} : { mainOnly: true }),
  }
  const principal = actor.kind === 'user' ? actor.principal : undefined
  // Story 720: an administrator's plain Save of a Library item keeps its draft in Main, as a
  // page's does (716); anything with no draft, and a publish, meets the refusal below.
  const draft = actor.kind === 'user' ? actor.draftInMain : undefined
  if (
    draft &&
    items.every((item) => item.draft === true && item.kind === 'library') &&
    (await mayDraftInMain(db, principal))
  ) {
    for (const w of covering.values())
      if (!draft.workflows.includes(w.name)) draft.workflows.push(w.name)
    return undefined
  }
  const overridable = items.every((item) => item.mainOnly || OVERRIDABLE.has(item.does))
  const said = (why: string) => (by.mainOnly ? `${coveredBy(by)}. ${why}` : why)
  const refused = (reason: string, extra: Partial<CoveredBy> = {}) => ({
    refusal: {
      ok: false as const,
      kind: 'covered' as const,
      status: 409,
      reason,
      covered: { ...by, ...extra },
    },
  })
  const without = actor.withoutApproval
  if (without?.reason !== undefined) {
    const why = overridable
      ? await withoutApprovalRefused(db, principal, options.on, without.reason)
      : coveredWords(by)
    if (why) return refused(said(why))
    const workflows = [...covering.values()]
    for (const w of workflows)
      if (!without.workflows.includes(w.name)) without.workflows.push(w.name)
    return {
      passed: { workflows, reason: without.reason.trim(), item: { ...first.item, name: by.page } },
    }
  }
  // Story 671: a workflow covering a kind has no publisher's skip.
  if (without) return refused(SKIP_WORDS.kinds(first.workflow.name))
  const barred = overridable
    ? await withoutApprovalRefused(db, principal, options.on)
    : coveredWords(by)
  const reason = by.mainOnly ? said(barred ?? WITHOUT_APPROVAL_WORDS.noReason) : coveredWords(by)
  return refused(reason, barred ? {} : { mayOverride: true })
}

/** Who acted, for the record of a write let past its workflows. */
const whoOf = (actor: MediaActor) =>
  actor.kind === 'user'
    ? { key: actor.principal.id, name: actor.principal.name }
    : { key: null, name: actor.kind === 'member' ? actor.member.name : actor.name }

/**
 * Story 684: an administrator's write to Main past a kind's workflows, on the record: the audit
 * log says whose approval it went without and why, and each workflow's approvers are told once.
 */
export async function recordKindPassed(
  db: Db,
  actor: MediaActor,
  passed: { workflows: SchemaWorkflow[]; reason: string; item: KindItem },
  tell?: TellOptions,
): Promise<void> {
  const who = whoOf(actor)
  const names = passed.workflows.map((w) => `"${w.name}"`).join(', ')
  await recordAudit(db, {
    category:
      passed.item.kind === 'media'
        ? 'media'
        : passed.item.kind === 'library'
          ? 'content'
          : passed.item.kind === 'settings'
            ? 'settings'
            : 'schema',
    action: 'Without approval',
    entityType: passed.item.kind,
    entityKey: passed.item.key,
    entityName: passed.item.name ?? null,
    detail: `Without the approval of ${names}: ${passed.reason}`,
    source: actor.origin.source === 'cli' ? 'cli' : 'request',
    userKey: who.key,
    userName: who.name,
    ipAddress: actor.origin.ipAddress ?? null,
  })
  if (!who.key) return
  const key = new Bun.CryptoHasher('sha1')
    .update(`${passed.item.kind}:${passed.item.key ?? passed.item.name ?? ''}`)
    .digest('hex')
  await tellApprovers(db, tell ?? {}, {
    subject: { kind: 'item', key, name: passed.item.name ?? passed.item.key ?? '' },
    workflows: passed.workflows,
    reason: passed.reason,
    by: { key: who.key, name: who.name },
  })
}

/** Story 684: the gate the media and Library operations ask in Main, for one kind. */
export function kindGate(
  db: Db,
  kind: 'media' | 'library',
  options: { on: () => boolean; workspaceOnly?: () => boolean; tell?: TellOptions },
) {
  return async (
    actor: MediaActor,
    write: { key: string | null; name?: string; does: KindDoing },
  ): Promise<KindGateAnswer> => {
    const verdict = await kindCoveredInMain(db, actor, [{ kind, ...write }], {
      on: options.on(),
      workspaceOnly: options.workspaceOnly?.() === true,
    })
    if (!verdict) return undefined
    if ('refusal' in verdict) return { refusal: verdict.refusal }
    return { after: () => recordKindPassed(db, actor, verdict.passed, options.tell) }
  }
}

/**
 * Story 684: the Management API's writes of types and code, and of settings, and what each does.
 * Story 708: a webhook is the environment's own, so its writes are of no kind.
 */
const TYPES_WRITE =
  /^(Post|Put|Delete|Patch)(DocumentType|MediaType|MemberType|DataType|PartialView|Script|Stylesheet|Template)/
const SETTINGS_WRITE = /^(Post|Put|Delete|Patch)RedirectManagement/
/** Answers that are reads, though sent with a POST. */
const READS = /AvailableCompositions|QueryExecute|Filter$/

/** Story 906: a folder made, renamed, moved or deleted (an empty one), or a type moved in its tree. */
const ARRANGES = /Folder(ById|ByPath|ByIdMove)?$|^Put(Document|Media|Member|Data)TypeByIdMove$/

/** The kind a Management API write is of, and what it does; undefined for the rest. Pure. */
export function kindOfOperation(
  operationId: string,
  method: string,
): Omit<KindItem, 'key' | 'name'> | undefined {
  if (method === 'GET' || method === 'HEAD' || READS.test(operationId)) return undefined
  const kind = TYPES_WRITE.test(operationId)
    ? 'types'
    : SETTINGS_WRITE.test(operationId)
      ? 'settings'
      : undefined
  if (!kind) return undefined
  const does: KindDoing = operationId.startsWith('Delete')
    ? 'delete'
    : /Move$|MoveToRecycleBin$/.test(operationId)
      ? 'move'
      : operationId.startsWith('Post')
        ? 'make'
        : 'change'
  return {
    kind,
    does,
    ...(ARRANGES.test(operationId) ? { arranges: true } : {}),
    ...(/MemberType/.test(operationId) ? { mainOnly: true } : {}),
  }
}

/** What a request's gate answers: refused, as the problem the covered prompt reads, or let past. */
export type RequestGate = Response | { after(): Promise<void> } | undefined

/**
 * Story 684: the rule asked by a route writing files of these kinds in Main: the problem it
 * answers when refused, or what records a write an administrator made past the workflows.
 */
export async function gateKindRequest(
  db: Db,
  actor: MediaActor,
  items: readonly KindItem[],
  options: { on: boolean; workspaceOnly?: boolean; tell?: TellOptions },
): Promise<RequestGate> {
  const verdict = await kindCoveredInMain(db, actor, items, {
    on: options.on,
    ...(options.workspaceOnly ? { workspaceOnly: true } : {}),
  })
  if (!verdict) return undefined
  if ('refusal' in verdict)
    return problemResponse(coveredProblem(verdict.refusal.covered, verdict.refusal.reason))
  return { after: () => recordKindPassed(db, actor, verdict.passed, options.tell) }
}

/** A route's answer, recorded as let past the workflows where it went ahead. */
export async function runGated(gate: RequestGate, run: () => Promise<Response>): Promise<Response> {
  if (gate instanceof Response) return gate
  const answer = await run()
  if (gate && answer.ok) await gate.after()
  return answer
}

/** `runGated` for a scope's run, whatever it answers: recorded where it answered a success. */
export async function runGatedAny<T>(
  gate: { after(): Promise<void> },
  run: () => Promise<T>,
): Promise<T> {
  const answer = await run()
  const ok =
    answer instanceof Response ? answer.ok : (answer as { ok?: unknown } | undefined)?.ok === true
  if (ok) await gate.after()
  return answer
}
