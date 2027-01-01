/**
 * A write to Main of media, the Library, types and code, settings or a blueprint is refused: it
 * is made in a workspace (story 1119). One rule, asked by the media and Library operations and by
 * every route that writes a file of these kinds in Main. A member type, which no workspace holds
 * (540), is written there, held by a workflow naming types unless an administrator gives a
 * reason (672), on the record and told to the approvers. docs/workspaces.md, "What may write to
 * Main".
 */
import {
  type CoveredBy,
  coveredBy,
  coveredWords,
  type KindDoing,
  type KindGateAnswer,
  MEDIA_NOT_CHANGED,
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
import { type Db, NodeRepository, RedirectRepository, readWorkflows } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { isMemberTypeKey, isWorkflowKey } from './definition-tree.ts'
import {
  type TellOptions,
  tellApprovers,
  WITHOUT_APPROVAL_WORDS,
  withoutApprovalRefused,
} from './without-approval.ts'
import { SKIP_WORDS, workflowKindOfFile } from './workspace-requests.ts'

/** One item a write to Main touches, of a kind. */
export interface KindItem {
  kind: WorkflowKind | 'blueprint'
  key: string | null
  name?: string
  does: KindDoing
  /** Story 906: it only arranges things, as a folder or a move in a tree does: Main takes it. */
  arranges?: boolean
  /** What no workspace holds, a member type (story 540), an earlier version of media or a redirect the site recorded, so Main alone may take it. */
  mainOnly?: boolean
}

/** The workflows naming a kind, in the order the site keeps them. Pure. */
export const workflowsCovering = (
  all: readonly SchemaWorkflow[],
  kind: WorkflowKind,
): SchemaWorkflow[] => all.filter((w) => (w.appliesTo.kinds ?? []).includes(kind))

const workflowsNaming = (all: readonly SchemaWorkflow[], { kind }: KindItem) =>
  kind === 'blueprint' ? [] : workflowsCovering(all, kind)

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
  if (item.key && (item.kind === 'media' || item.kind === 'library' || item.kind === 'blueprint')) {
    const node = await new NodeRepository(db).byKey(item.key).catch(() => undefined)
    if (node?.text) return node.text
  }
  if (item.key && !UUID.test(item.key)) return item.key
  return item.kind === 'blueprint' ? 'Blueprint' : WORKFLOW_KIND_WORDS[item.kind]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A write of what a workspace holds is refused, nothing let past. */
async function onlyFromWorkspace(db: Db, item: KindItem): Promise<KindVerdict> {
  const covered: CoveredBy = {
    workspaceOnly: true,
    page: await nameOf(db, item),
    key: item.key,
    ...(item.kind === 'blueprint' ? {} : { kind: item.kind }),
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
 * Whether these writes to Main may go ahead. People, the command line and API clients are asked,
 * administrators included; the site itself and a member are not. What only arranges things is let
 * through (story 906). A member type goes ahead unless a workflow names types; then it takes an
 * administrator's reason, whatever is done to it, on a site that allows it. Files a developer
 * changes in the site's own folder (`folder`) go ahead too where no workflow names their kind.
 */
export async function kindCoveredInMain(
  db: Db,
  actor: MediaActor,
  written: readonly KindItem[],
  options: { on: boolean; folder?: boolean; workflows?: readonly SchemaWorkflow[] },
): Promise<KindVerdict> {
  if (actor.kind !== 'user' && actor.kind !== 'operator') return undefined
  const items = written.filter((item) => !item.arranges)
  if (items.length === 0) return undefined
  const all = options.workflows ?? (await readWorkflows(db)).map((s) => s.workflow)
  const held = items.find(
    (one) => !one.mainOnly && !(options.folder && workflowsNaming(all, one).length === 0),
  )
  if (held) return onlyFromWorkspace(db, held)
  const item = items.find((one) => one.mainOnly)
  const covering = item ? workflowsNaming(all, item) : []
  const [first] = covering
  if (!item || !first) return undefined
  const by: CoveredBy = {
    workflow: first.name,
    page: await nameOf(db, item),
    key: item.key,
    ...(item.kind === 'blueprint' ? {} : { kind: item.kind }),
    mainOnly: true,
  }
  const principal = actor.kind === 'user' ? actor.principal : undefined
  const refused = (reason: string, extra: Partial<CoveredBy> = {}) => ({
    refusal: {
      ok: false as const,
      kind: 'covered' as const,
      status: 409,
      reason,
      covered: { ...by, ...extra },
    },
  })
  const said = (why: string) => `${coveredBy(by)}. ${why}`
  const without = actor.withoutApproval
  if (without?.reason !== undefined) {
    const why = await withoutApprovalRefused(db, principal, options.on, without.reason)
    if (why) return refused(said(why))
    return {
      passed: {
        workflows: covering,
        reason: without.reason.trim(),
        item: { ...item, name: by.page },
      },
    }
  }
  // Story 671: a workflow covering a kind has no publisher's skip.
  if (without) return refused(SKIP_WORDS.kinds(first.name))
  const barred = await withoutApprovalRefused(db, principal, options.on)
  return refused(
    said(barred ?? WITHOUT_APPROVAL_WORDS.noReason),
    barred ? {} : { mayOverride: true },
  )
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

/** Media that code writes in Main, naming no workspace: added and deleted, unless a workflow covers media. */
async function mediaByCode(db: Db, item: KindItem): Promise<KindGateAnswer> {
  if (item.does === 'change' || item.does === 'move')
    return { refusal: { ok: false, kind: 'invalid', status: 400, reason: MEDIA_NOT_CHANGED } }
  const [first] = workflowsNaming(
    (await readWorkflows(db)).map((s) => s.workflow),
    item,
  )
  if (!first) return undefined
  const covered: CoveredBy = {
    workflow: first.name,
    page: await nameOf(db, item),
    key: item.key,
    kind: 'media',
  }
  return {
    refusal: { ok: false, kind: 'covered', status: 409, reason: coveredWords(covered), covered },
  }
}

/** Story 684: the gate the media and Library operations ask in Main, for one kind. */
export function kindGate(
  db: Db,
  kind: 'media' | 'library',
  options: { on: () => boolean; tell?: TellOptions },
) {
  return async (
    actor: MediaActor,
    write: { key: string | null; name?: string; does: KindDoing; mainOnly?: boolean },
  ): Promise<KindGateAnswer> => {
    if (kind === 'media' && actor.kind === 'user' && actor.siteCode)
      return mediaByCode(db, { kind, ...write })
    const verdict = await kindCoveredInMain(db, actor, [{ kind, ...write }], {
      on: options.on(),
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
const BLUEPRINT_WRITE = /^(Post|Put|Delete)DocumentBlueprint/
/** Answers that are reads, though sent with a POST. */
const READS = /AvailableCompositions|QueryExecute|Filter$/

/** Story 906: a folder made, renamed, moved or deleted (an empty one), or a type or blueprint moved in its tree. */
const ARRANGES =
  /Folder(ById|ByPath|ByIdMove)?$|^Put(Document|Media|Member|Data)TypeByIdMove$|^PutDocumentBlueprintByIdMove$/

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
      : BLUEPRINT_WRITE.test(operationId)
        ? 'blueprint'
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

/** A redirect as a write of it is held: a workspace holds one added by hand (story 544), and no other. */
export async function redirectItem(db: Db, item: KindItem): Promise<KindItem> {
  if (item.kind !== 'settings' || !item.key) return item
  const found = await new RedirectRepository(db).byKey(item.key)
  return found?.source === 'manual' ? item : { ...item, mainOnly: true }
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
  options: { on: boolean; tell?: TellOptions },
): Promise<RequestGate> {
  const verdict = await kindCoveredInMain(db, actor, items, { on: options.on })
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
