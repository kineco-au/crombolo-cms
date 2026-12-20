/**
 * The Approvals section's and the page tab's reads and actions (story 028),
 * under `<backoffice>/crombolo/api/approvals/`, and saving a workflow drawn in
 * the designer back to `components/workflows/`. docs/workflows.md.
 *
 * A workflow is written as its file, validated against the whole set first,
 * then synced at once, so the gate follows it without a restart; the file is
 * the truth, as for forms, and a read-only schema directory refuses the save.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { CHANGE_CLASSES, needsAcceptance, type SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalRepository,
  type ApprovalScheduleEntry,
  type Db,
  readAllWorkflows,
  readWorkflowsSwitch,
  syncWorkflows,
  UserGroupRepository,
  type Workspace,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import {
  DefinitionWriteError,
  isExportName,
  loadSchemaDirectory,
  readSetupText,
  setupModel,
  setupPlacesOf,
  setupText,
  validateWorkflows,
  WORKFLOWS_DIR,
  workflowFromTable,
  workflowVersion,
} from '@crombolo/schema'
import { ApprovalRefused, type Approvals } from './approvals.ts'
import { folderOf, folderPath, foldersIn } from './definition-folders.ts'
import { definitionSource, saveDefinitionSource } from './definition-source.ts'
import { any, type Gate, type Params, read, routeTable, write } from './route-table.ts'
import { createWorkflowsSwitch, type TurnOff } from './workflows-switch.ts'
import { withLosses } from './workspace-losses.ts'
import { type InProgress, RequestRefused, type WorkspaceRequests } from './workspace-requests.ts'

export interface ApprovalsApiContext {
  db: Db
  approvals: Approvals
  principal: Principal
  schemaDir: string
  /** Where workflows are kept, in `workflows/` (story 527). */
  componentsDir: string
  /** The site's code is locked, so no workflow is changed, in Main or a workspace (story 527). */
  codeLocked?: boolean
  /** False on a deployed node with no schema store: a save would not last. */
  writable: boolean
  onChanged?: () => Promise<void>
  /** Story 392: `schemaDir` is a workspace's copy, so nothing is synced from it. */
  inWorkspace?: boolean
  /** Story 543: asked before each write; refuses a content write on a locked site. */
  gate?: Gate
  /** Story 666: workspaces sent for approval, where workspaces are on. */
  workspaceRequests?: WorkspaceRequests
  /** Story 666: where content is locked, only a staged change is decided, as it is merged. */
  lockedRefusal?: (workspace: Workspace) => Response | undefined
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

/** Story 693: every workspace in progress under a workflow; none where workspaces are off. */
const inProgressOf = async (ctx: ApprovalsApiContext): Promise<InProgress[]> =>
  ctx.workspaceRequests ? ctx.workspaceRequests.inProgress(ctx.principal) : []

/** The workflows in `components/workflows/`, synced into the database: what the gate reads. */
export async function syncWorkflowFiles(db: Db, schemaDir: string, componentsDir?: string) {
  const workflows = loadSchemaDirectory(schemaDir, { componentsDir }).set.workflows ?? []
  return syncWorkflows(
    db,
    workflows.map((workflow) => ({ workflow, version: workflowVersion(workflow) })),
  )
}

/** Story 687: turning workflows off and on, over Main's files and requests. */
export function workflowsSwitchFor(place: {
  db: Db
  schemaDir: string
  componentsDir: string
  codeLocked?: boolean
  writable: boolean
  requests?: () => WorkspaceRequests | undefined
  onChanged?: () => Promise<void>
}) {
  return createWorkflowsSwitch({
    db: place.db,
    schemaDir: place.schemaDir,
    componentsDir: place.componentsDir,
    readOnly: () =>
      place.codeLocked
        ? READ_ONLY_WORDS.locked
        : !place.writable
          ? READ_ONLY_WORDS.site
          : undefined,
    requests: place.requests,
    sync: () => syncWorkflowFiles(place.db, place.schemaDir, place.componentsDir),
    onChanged: place.onChanged,
  })
}

const switchOf = (ctx: ApprovalsApiContext) =>
  workflowsSwitchFor({
    db: ctx.db,
    schemaDir: ctx.schemaDir,
    componentsDir: ctx.componentsDir,
    codeLocked: ctx.codeLocked,
    writable: ctx.writable,
    requests: () => ctx.workspaceRequests,
    onChanged: ctx.onChanged,
  })

/** Story 687: what turning off asks, from a request's body. */
export const turnOffOf = (b: Record<string, unknown>): TurnOff => {
  const names = (value: unknown) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  return {
    accept: names(b.accept),
    reject: names(b.reject),
    ...(b.configuration === 'keep' || b.configuration === 'remove'
      ? { configuration: b.configuration as 'keep' | 'remove' }
      : {}),
  }
}

/** Turned off or on, or the workspaces to decide first. */
async function onSwitch(request: Request, ctx: ApprovalsApiContext, alias?: string) {
  if (!mayReadWorkflows(ctx.principal)) return mayNotRead()
  const sw = switchOf(ctx)
  const { principal } = ctx
  if (request.method === 'GET')
    return json({
      ok: true,
      ...(await sw.state()),
      waiting: await sw.waiting(principal, alias),
    })
  if (request.method !== 'POST') return undefined
  const b = await bodyOf(request)
  try {
    if (b.on === true) {
      if (alias) await sw.oneOn(principal, alias, mayChangeWorkflows(principal))
      else await sw.allOn(principal)
      return json({ ok: true, ...(await sw.state()) })
    }
    const done = alias
      ? await sw.oneOff(principal, alias, turnOffOf(b), mayChangeWorkflows(principal))
      : await sw.allOff(principal, turnOffOf(b))
    return json({ ok: true, ...done, ...(await sw.state()) })
  } catch (error) {
    if (error instanceof RequestRefused)
      return json({ ok: false, message: error.message, items: error.items }, error.status)
    throw error
  }
}

/** The site's definitions as the context has them. */
const loadedOf = (ctx: ApprovalsApiContext) =>
  loadSchemaDirectory(ctx.schemaDir, { componentsDir: ctx.componentsDir })

/** Main's workflows synced from its files; a workspace's wait for its merge. */
const syncedFrom = (ctx: ApprovalsApiContext) =>
  ctx.inWorkspace
    ? Promise.resolve(null)
    : syncWorkflowFiles(ctx.db, ctx.schemaDir, ctx.componentsDir)

/** Reading workflows, in Settings (story 674). Deciding on a page is separate. */
const mayReadWorkflows = (principal: Principal): boolean =>
  principal.isAdmin || hasSection(principal, 'settings')

/** Changing them: Settings, and Code, since a workflow is code (stories 527, 674). */
const mayChangeWorkflows = (principal: Principal): boolean =>
  principal.isAdmin || (hasSection(principal, 'settings') && hasSection(principal, 'code'))

type ReadOnlyBecause = 'locked' | 'site' | 'code'

/** Why workflows cannot be changed here, or null. */
const readOnlyBecause = (ctx: ApprovalsApiContext): ReadOnlyBecause | null =>
  ctx.codeLocked
    ? 'locked'
    : !ctx.writable
      ? 'site'
      : !mayChangeWorkflows(ctx.principal)
        ? 'code'
        : null

/** Story 674: the workspaces waiting under a workflow, by the key of their request and name. */
async function waitingWorkspaces(db: Db, id: string) {
  const parts = await new ApprovalRepository(db).waitingPartsUnder(id)
  const requests = new WorkspaceRequestRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const out: Array<{ key: string; page: string }> = []
  for (const part of parts) {
    const request = part.workspaceRequestId
      ? await requests.byId(part.workspaceRequestId)
      : undefined
    const workspace = request ? await workspaces.byId(request.workspaceId) : undefined
    if (request && workspace) out.push({ key: request.key, page: workspace.name })
  }
  return out
}

async function changePreview(
  ctx: ApprovalsApiContext,
  principal: Principal,
  workflow: SchemaWorkflow,
) {
  const id = workflow.key ?? workflow.alias
  const stored = (await ctx.approvals.workflows()).find(
    (s) => (s.workflow.key ?? s.workflow.alias) === id,
  )
  const version = workflowVersion(workflow)
  if (stored && stored.version === version) return []
  // A scheduled request is decided already: a change leaves it alone.
  const waiting = (await ctx.approvals.inFlight(principal)).filter(
    (r) => r.state === 'waiting' && (r.workflow.key ?? r.workflow.alias) === id,
  )
  return [
    ...waiting.map((r) => ({ key: r.key, page: r.nodeName, outcome: workflow.onChange })),
    ...(await waitingWorkspaces(ctx.db, id)).map((w) => ({ ...w, outcome: workflow.onChange })),
  ]
}

/** What deleting a workflow would do: its waiting requests are withdrawn. */
async function removalPreview(ctx: ApprovalsApiContext, principal: Principal, alias: string) {
  const stored = (await ctx.approvals.workflows()).find((s) => s.workflow.alias === alias)
  if (!stored) return []
  const id = stored.workflow.key ?? stored.workflow.alias
  const waiting = (await ctx.approvals.inFlight(principal)).filter(
    (r) => r.state === 'waiting' && (r.workflow.key ?? r.workflow.alias) === id,
  )
  return [
    ...waiting.map((r) => ({ key: r.key, page: r.nodeName, outcome: 'withdraw' as const })),
    ...(await waitingWorkspaces(ctx.db, id)).map((w) => ({ ...w, outcome: 'withdraw' as const })),
  ]
}

/**
 * Story 674: deleting a workflow with requests waiting under it raises the finding a merge
 * raised when workflows were a workspace's (`workflow-requests-withdrawn`): refused until it
 * is accepted.
 */
async function removalFindings(ctx: ApprovalsApiContext, alias: string, accepted: string[]) {
  const stored = (await ctx.approvals.workflows()).find((s) => s.workflow.alias === alias)
  if (!stored) return []
  const costed = await withLosses(ctx.db, [
    {
      id: `workflow-removed:${alias}`,
      kind: 'workflow-removed' as const,
      class: CHANGE_CLASSES['workflow-removed'],
      subject: alias,
      accept: needsAcceptance('workflow-removed'),
      says: `The workflow "${stored.workflow.name}" is removed.`,
    },
  ])
  return costed.filter((f) => f.accept && !accepted.includes(f.kind) && !accepted.includes(f.id))
}

/**
 * `schedule`: `[{ culture, publishTime, unpublishTime }]`, times in ISO form.
 * A time that does not parse stays an invalid date, which the engine refuses.
 */
function readSchedule(value: unknown): ApprovalScheduleEntry[] | null {
  if (!Array.isArray(value)) return null
  const time = (t: unknown) => (typeof t === 'string' && t ? new Date(t) : null)
  return value.map((e: Record<string, unknown>) => ({
    culture: typeof e?.culture === 'string' && e.culture ? e.culture : null,
    publishTime: time(e?.publishTime),
    unpublishTime: time(e?.unpublishTime),
  }))
}

interface Call {
  request: Request
  ctx: ApprovalsApiContext
}

const bodyOf = async (request: Request) =>
  (await request.json().catch(() => ({}))) as Record<string, unknown>
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const mayNotRead = () =>
  json({ ok: false, message: 'You do not have access to set up workflows.' }, 403)

const decide =
  (verb: 'approve' | 'send-back' | 'withdraw') =>
  async ({ request, ctx }: Call, { key }: Params) => {
    const { approvals, principal } = ctx
    const b = await bodyOf(request)
    if (verb === 'approve')
      return json(
        await approvals.approve(
          principal,
          key as string,
          text(b.stage),
          text(b.comment),
          text(b.seen),
        ),
      )
    if (verb === 'send-back')
      return json(
        await approvals.sendBack(principal, key as string, text(b.stage), text(b.comment)),
      )
    return json(await approvals.withdraw(principal, key as string))
  }

/** Story 666: the workspace a request's key names, decided as the remote's routes decide it. */
async function requestWorkspace(ctx: ApprovalsApiContext, key: string) {
  const requests = ctx.workspaceRequests
  const workspace = requests ? await requests.workspaceOf(key) : undefined
  if (!requests || !workspace) return json({ ok: false, message: 'There is no such request.' }, 404)
  return { requests, workspace }
}

const workspaceDecide =
  (verb: 'approve' | 'send-back') =>
  async ({ request, ctx }: Call, { key }: Params) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    const locked = ctx.lockedRefusal?.(found.workspace)
    if (locked) return locked
    const b = await bodyOf(request)
    const note = text(b.note)?.trim() ? text(b.note) : undefined
    if (text(b.workflow))
      await found.requests.decide(ctx.principal, found.workspace, verb, {
        workflow: text(b.workflow),
        ...(note ? { note } : {}),
      })
    else await found.requests.decideMine(ctx.principal, found.workspace, verb, note)
    return json({ ok: true, ...(await found.requests.inFull(ctx.principal, key as string)) })
  }

const pageOf = (url: URL) => {
  const skip = Math.max(0, Number(url.searchParams.get('skip') ?? 0) || 0)
  const take = Math.min(100, Math.max(1, Number(url.searchParams.get('take') ?? 25) || 25))
  return { skip, take }
}

/** The Approvals API's routes, below `approvals/`. */
export const approvalsRoutes = routeTable<Call>([
  read('page/:key', async ({ ctx }, { key }) =>
    json(await ctx.approvals.forPage(ctx.principal, key as string)),
  ),
  write('POST', 'page/:key/send', 'content', async ({ request, ctx }, { key }) => {
    const b = await bodyOf(request)
    const cultures = Array.isArray(b.cultures) ? b.cultures.map(String) : null
    return json(
      await ctx.approvals.send(
        ctx.principal,
        key as string,
        b.action === 'unpublish' ? 'unpublish' : 'publish',
        cultures && cultures.length > 0 ? cultures : null,
        text(b.comment),
        readSchedule(b.schedule),
      ),
    )
  }),
  read('request/:key', async ({ ctx }, { key }) =>
    json({ ok: true, ...(await ctx.approvals.inFull(ctx.principal, key as string)) }),
  ),
  write('POST', 'request/:key/approve', 'content', decide('approve')),
  write('POST', 'request/:key/send-back', 'content', decide('send-back')),
  write('POST', 'request/:key/withdraw', 'content', decide('withdraw')),
  // Story 666: a workspace's request, by its key, each item marked, approved or sent back whole.
  read('workspace/:key', async ({ ctx }, { key }) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    return json({ ok: true, ...(await found.requests.inFull(ctx.principal, key as string)) })
  }),
  write('POST', 'workspace/:key/mark', 'allowed', async ({ request, ctx }, { key }) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    const b = await bodyOf(request)
    const mark = b.mark === 'accepted' || b.mark === 'rejected' ? b.mark : null
    if (b.mark !== null && b.mark !== undefined && !mark)
      return json({ ok: false, message: 'A mark is accepted, rejected or null.' }, 400)
    if (!text(b.item)) return json({ ok: false, message: 'Name the item to mark.' }, 400)
    return json({
      ok: true,
      ...(await found.requests.mark(ctx.principal, found.workspace, {
        item: text(b.item) as string,
        mark,
        ...(text(b.note) !== undefined ? { note: text(b.note) } : {}),
        ...(text(b.workflow) ? { workflow: text(b.workflow) } : {}),
      })),
    })
  }),
  // Story 696: its choices changed, by its sender or an approver at its stage now.
  write('POST', 'workspace/:key/choices', 'allowed', async ({ request, ctx }, { key }) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    const b = await bodyOf(request)
    await found.requests.choose(
      ctx.principal,
      found.workspace,
      found.requests.choicesAsked(b.choices),
    )
    return json({ ok: true, ...(await found.requests.inFull(ctx.principal, key as string)) })
  }),
  write('POST', 'workspace/:key/approve', 'allowed', workspaceDecide('approve')),
  write('POST', 'workspace/:key/send-back', 'allowed', workspaceDecide('send-back')),
  read('waiting', async ({ ctx }) =>
    json({ items: await ctx.approvals.waitingFor(ctx.principal) }),
  ),
  read('in-flight', async ({ ctx }) =>
    json({ items: await ctx.approvals.inFlight(ctx.principal) }),
  ),
  read('history', async ({ request, ctx }) => {
    const { skip, take } = pageOf(new URL(request.url))
    return json(await ctx.approvals.finished(ctx.principal, skip, take))
  }),
  read('requests', async ({ request, ctx }) => {
    const url = new URL(request.url)
    const { skip, take } = pageOf(url)
    const flag = (name: string, otherwise: boolean) => {
      const value = url.searchParams.get(name)
      return value === null ? otherwise : value === 'true'
    }
    const include = { pending: flag('pending', true), decided: flag('decided', false) }
    return json(await ctx.approvals.requests(ctx.principal, include, skip, take))
  }),
  // Whether Approvals and a page's Workflow tab show: a workflow, or a request still open.
  read('active', async ({ ctx }) => {
    // Story 687: off, nothing of approvals is shown, as if none had been set up.
    if (!(await readWorkflowsSwitch(ctx.db)).on)
      return json({ active: false, workflows: 0, mayDesign: mayChangeWorkflows(ctx.principal) })
    const workflows = (await ctx.approvals.workflows()).length
    const active = workflows > 0 || (await ctx.approvals.inFlight(ctx.principal)).length > 0
    return json({ active, workflows, mayDesign: mayChangeWorkflows(ctx.principal) })
  }),
  read('workflows', async ({ ctx }) => {
    if (!mayReadWorkflows(ctx.principal)) return mayNotRead()
    const loaded = loadedOf(ctx)
    const folderIn = (file: string | undefined) =>
      file ? folderOf(ctx.componentsDir, 'workflows', file) : ''
    // Story 693: how many workspaces each holds, for administrators only.
    const held = ctx.principal.isAdmin ? await inProgressOf(ctx) : undefined
    const count = (alias: string) =>
      held ? { inProgress: held.filter((w) => w.workflow.alias === alias).length } : {}
    return json({
      items: (ctx.inWorkspace
        ? (loaded.set.workflows ?? [])
        : (await readAllWorkflows(ctx.db)).map((s) => s.workflow)
      ).map((workflow) => ({
        ...workflow,
        folder: folderIn(loaded.files.get(`workflow:${workflow.alias}`)),
        ...count(workflow.alias),
      })),
      folders: foldersIn(ctx.componentsDir, 'workflows'),
      readOnlyBecause: readOnlyBecause(ctx),
      editable: readOnlyBecause(ctx) === null,
      // Story 687: the switch for the whole site, and whether this person may turn it.
      switch: { ...(await readWorkflowsSwitch(ctx.db)), mayTurn: ctx.principal.isAdmin },
      groups: (await new UserGroupRepository(ctx.db).all()).map((g) => ({
        alias: g.alias,
        name: g.name,
      })),
      contentTypes: loaded.set.contentTypes.map((t) => ({ alias: t.alias, name: t.name })),
    })
  }),
  // Story 687: workflows turned off and on, the whole site's or one's.
  any('switch', 'allowed', ({ request, ctx }) => onSwitch(request, ctx)),
  any('switch/:alias', 'allowed', ({ request, ctx }, { alias }) =>
    onSwitch(request, ctx, alias as string),
  ),
  // Story 693: the workspaces in progress under one workflow, for administrators.
  read('workflows/:alias/workspaces', async ({ ctx }, { alias }) => {
    if (!ctx.principal.isAdmin)
      return json({ ok: false, message: 'Only an administrator sees the workspaces in it.' }, 403)
    return json({
      items: (await inProgressOf(ctx)).filter((w) => w.workflow.alias === alias),
    })
  }),
  any('workflows/:alias/source', 'content', ({ request, ctx }, { alias }) => {
    if (!mayReadWorkflows(ctx.principal)) return mayNotRead()
    return workflowSource(ctx, alias as string, request)
  }),
  // Only says what a change would do; nothing is written.
  any('workflows/:alias/preview', 'allowed', (call, { alias }) =>
    designWorkflow(call, alias as string, true),
  ),
  any('workflows/:alias', 'content', (call, { alias }) =>
    designWorkflow(call, alias as string, false),
  ),
])

export async function handleApprovalsApi(
  request: Request,
  path: string,
  ctx: ApprovalsApiContext,
): Promise<Response | undefined> {
  try {
    return await approvalsRoutes.handle(request, path, { request, ctx }, ctx.gate)
  } catch (error) {
    if (error instanceof ApprovalRefused)
      return json(
        { ok: false, message: error.message, ...(error.changed ? { changed: true } : {}) },
        error.status,
      )
    throw error
  }
}

/** A workflow saved or deleted from the designer, or with `preview`, what that would do. */
async function designWorkflow(
  { request, ctx }: Call,
  alias: string,
  preview: boolean,
): Promise<Response | undefined> {
  const { principal } = ctx
  if (!mayReadWorkflows(principal)) return mayNotRead()
  const here = loadedOf(ctx).files.get(`workflow:${alias}`)
  const file = here ?? join(ctx.componentsDir, WORKFLOWS_DIR, `${alias}.ts`)
  if (request.method === 'DELETE') {
    if (preview) return json({ ok: true, affected: await removalPreview(ctx, principal, alias) })
    if (readOnlyBecause(ctx)) return readOnly(ctx)
    if (!existsSync(file)) return json({ ok: false, message: 'There is no such workflow.' }, 404)
    const asked = await bodyOf(request)
    const accepted = Array.isArray(asked.accept) ? asked.accept.map(String) : []
    const findings = await removalFindings(ctx, alias, accepted)
    if (findings.length > 0)
      return json({ ok: false, message: findings.map((f) => f.says).join(' '), findings }, 409)
    rmSync(file)
    await ctx.onChanged?.()
    return json({ ok: true, report: await syncedFrom(ctx) })
  }
  if (request.method !== 'PUT' && request.method !== 'POST') return undefined
  const b = await bodyOf(request)
  const given = b.workflow as SchemaWorkflow
  if (typeof given?.alias !== 'string' || !isExportName(given.alias))
    return json(
      {
        ok: false,
        message: `"${given?.alias ?? ''}" cannot name a workflow: use letters and digits, as in policySignOff.`,
      },
      400,
    )
  const loaded = loadedOf(ctx)
  // It stays in its folder (story 289); a new one goes in the folder it was made in.
  const dir = here
    ? dirname(here)
    : join(ctx.componentsDir, WORKFLOWS_DIR, folderPath(b.folder) ?? '')
  const target = join(dir, `${given.alias}.ts`)
  const shown = `components/${relative(ctx.componentsDir, target).split(sep).join('/')}`
  const places = setupPlacesOf(loaded)
  // Written as its file and read back through the strict reader, as a hand-written one is.
  let text: string
  try {
    const previous = here && existsSync(here) ? readFileSync(here, 'utf8') : undefined
    text = setupText(target, previous, { kind: 'workflow', workflow: given }, places)
  } catch (error) {
    if (error instanceof DefinitionWriteError)
      return json({ ok: false, message: error.message }, 409)
    throw error
  }
  const parsed = setupModel(
    readSetupText(target, shown, text, 'workflow', places),
    shown,
    workflowFromTable,
  )
  if (!parsed.value) return json({ ok: false, problems: parsed.problems }, 400)
  const workflow = parsed.value
  const others = (loaded.set.workflows ?? []).filter(
    (w) => w.alias !== alias && w.alias !== workflow.alias,
  )
  const problems = validateWorkflows(
    [...others, workflow],
    new Set(loaded.set.contentTypes.map((t) => t.alias)),
  )
  const groups = new Set((await new UserGroupRepository(ctx.db).all()).map((g) => g.alias))
  workflow.stages.forEach((stage, i) => {
    for (const approver of stage.approvers)
      if (!groups.has(approver))
        problems.push({
          file: shown,
          path: `stage[${i}].approvers`,
          message: `there is no user group "${approver}"`,
        })
  })
  if (problems.length > 0) return json({ ok: false, problems }, 400)
  const affected = await changePreview(ctx, principal, workflow)
  if (preview) return json({ ok: true, affected })
  if (readOnlyBecause(ctx)) return readOnly(ctx)
  mkdirSync(dir, { recursive: true })
  // A renamed workflow leaves its old file behind otherwise.
  if (existsSync(file) && file !== target) rmSync(file)
  writeFileSync(target, text, 'utf8')
  await ctx.onChanged?.()
  return json({ ok: true, affected, report: await syncedFrom(ctx) })
}

/** A workflow's file as its Source tab shows it, and that tab's save (story 503). */
async function workflowSource(
  ctx: ApprovalsApiContext,
  alias: string,
  request: Request,
): Promise<Response | undefined> {
  const key = `workflow:${alias}`
  const source = definitionSource(ctx.schemaDir, loadedOf(ctx), key)
  if (!source) return json({ ok: false, message: 'There is no such workflow.' }, 404)
  const editable = readOnlyBecause(ctx) === null && !ctx.inWorkspace
  if (request.method === 'GET') return json({ ok: true, source, editable })
  if (request.method !== 'PUT') return undefined
  if (!editable) return json({ ok: false, message: 'This workflow cannot be changed here.' }, 403)
  const { content } = (await request.json().catch(() => ({}))) as { content?: unknown }
  const saved = await saveDefinitionSource({
    schemaDir: ctx.schemaDir,
    key,
    content,
    load: () => loadedOf(ctx),
    check: async (loaded) => {
      const workflow = (loaded.set.workflows ?? []).find((w) => w.alias === alias)
      const groups = new Set((await new UserGroupRepository(ctx.db).all()).map((g) => g.alias))
      const unknown = workflow?.stages.flatMap((s) => s.approvers).find((a) => !groups.has(a))
      return unknown ? `There is no user group "${unknown}".` : undefined
    },
    apply: async () => {
      await ctx.onChanged?.()
      await syncedFrom(ctx)
    },
    db: ctx.db,
  })
  return saved.ok
    ? json({ ok: true })
    : json(
        { ok: false, message: saved.message, ...(saved.line ? { line: saved.line } : {}) },
        saved.status,
      )
}

const READ_ONLY_WORDS: Record<ReadOnlyBecause, string> = {
  locked: "Workflows are kept with the site's code, which can't be changed on this site.",
  site: "Workflows are kept with this site's files, so they can't be changed here. Change the file in the site's code and deploy it.",
  code: "You don't have permissions to edit this page",
}

/** A change refused, saying why. */
const readOnly = (ctx: ApprovalsApiContext) =>
  json({ ok: false, message: READ_ONLY_WORDS[readOnlyBecause(ctx) ?? 'site'] }, 409)
