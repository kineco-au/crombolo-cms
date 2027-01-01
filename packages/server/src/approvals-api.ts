/**
 * The Inbox's workspace requests, a page's covering workflows for its Info tab (story 692), the
 * switch, and saving a workflow drawn in the designer back to `components/workflows/`, under
 * `<backoffice>/crombolo/api/approvals/`. docs/workflows.md.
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
  currentSchemaState,
  type Db,
  keepOlderFiles,
  Locks,
  readAllWorkflows,
  readOlderFiles,
  readWorkflowsSwitch,
  type SchemaStateRow,
  syncWorkflows,
  UserGroupRepository,
  updateSchemaStateHash,
  type WorkflowSyncReport,
  type Workspace,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import {
  bringWorkflowsLevel,
  DefinitionWriteError,
  hashSchemaSet,
  isExportName,
  loadSchemaDirectory,
  problemsSaid,
  readSetupText,
  type SchemaSet,
  setupModel,
  setupPlacesOf,
  setupText,
  validateWorkflows,
  WORKFLOWS_DIR,
  workflowFromTable,
  workflowPartProblems,
  workflowTextsAhead,
  workflowVersion,
} from '@crombolo/schema'
import { oneAtATime } from './adapters/change-recording.ts'
import { componentsDirOf, type SchemaFiles, savedWhole } from './adapters/schema-files.ts'
import { ApprovalRefused, type Approvals } from './approvals.ts'
import { folderOf, foldersIn, foldersOnDisk, nameFolder } from './definition-folders.ts'
import { definitionSource, saveDefinitionSource } from './definition-source.ts'
import { any, type Gate, type Params, read, routeTable, write } from './route-table.ts'
import { type DefinitionDirs, inCopy } from './synced-save.ts'
import { type ChangeWorkflows, createWorkflowsSwitch, type TurnOff } from './workflows-switch.ts'
import { losingAsked } from './workspace-loss-pages.ts'
import { withLosses } from './workspace-losses.ts'
import {
  asRequestRefused,
  type InProgress,
  RequestRefused,
  type WorkspaceRequests,
} from './workspace-requests.ts'

export interface ApprovalsApiContext {
  db: Db
  approvals: Approvals
  principal: Principal
  /** Main's definitions, with its workflows in `components/workflows/` (stories 527 and 674). */
  files: SchemaFiles
  /** The site's code is locked, so no workflow is changed, in Main or a workspace (story 527). */
  codeLocked?: boolean
  /** False on a deployed node with no schema store: a save would not last. */
  writable: boolean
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

/**
 * Main's workflows changed in a copy of its files, level with Settings (story 1228), and synced
 * into the database, which is what the gate reads: all of it or none (story 1097).
 */
export const changeWorkflows =
  (db: Db, files: SchemaFiles): ChangeWorkflows =>
  async (edit, kept) => {
    let report: WorkflowSyncReport | undefined
    const done = await savedWhole(db, files, async (tx, on) => {
      const { schemaDir, componentsDir = '' } = on ?? files
      await bringWorkflowsLevel(tx, schemaDir, componentsDir)
      await edit({ schemaDir, componentsDir })
      report = await syncWorkflowFiles(tx, schemaDir, componentsDir)
      await kept?.(tx)
      return { ok: true as const }
    })
    if (!done.ok) throw new ApprovalRefused(done.reason, 409)
    return report as WorkflowSyncReport
  }

/** The workflows in `components/workflows/`, synced into the database. */
async function syncWorkflowFiles(db: Db, schemaDir: string, componentsDir: string) {
  const load = () => loadSchemaDirectory(schemaDir, { componentsDir }).set
  const before = (await readAllWorkflows(db)).map((stored) => stored.workflow)
  const report = await syncWorkflows(
    db,
    (load().workflows ?? []).map((workflow) => ({ workflow, version: workflowVersion(workflow) })),
  )
  await db.locks.withLock(Locks.Schema, async () => {
    const [set, state] = [load(), await currentSchemaState(db)]
    if (onlyWorkflowsChanged(set, before, state.hash))
      await recordWorkflows(db, state, hashSchemaSet(set))
  })
  return report
}

/** The files' hash recorded, and the files the site was last synced from kept beside it. */
async function recordWorkflows(db: Db, state: SchemaStateRow, now: string) {
  const kept = await readOlderFiles(db)
  const from = kept?.state === state.id && kept.now === state.hash ? kept.from : state.hash
  await updateSchemaStateHash(db, state.id, now)
  await keepOlderFiles(db, from && from !== now ? { state: state.id, from, now } : undefined)
}

/**
 * Story 1224: whether the files are those the database was synced from but for their workflows.
 * Another change in them is left for the next start to find.
 */
export const onlyWorkflowsChanged = (
  set: SchemaSet,
  before: readonly SchemaWorkflow[],
  stored: string | null,
): boolean => stored !== null && hashSchemaSet({ ...set, workflows: [...before] }) === stored

/** Story 687: turning workflows off and on, over Main's files and requests. */
export function workflowsSwitchFor(place: {
  db: Db
  files: SchemaFiles
  codeLocked?: boolean
  writable: boolean
  requests?: () => WorkspaceRequests | undefined
}) {
  return createWorkflowsSwitch({
    db: place.db,
    readOnly: () =>
      place.codeLocked
        ? READ_ONLY_WORDS.locked
        : !place.writable
          ? READ_ONLY_WORDS.site
          : undefined,
    requests: place.requests,
    change: changeWorkflows(place.db, place.files),
  })
}

const switchOf = (ctx: ApprovalsApiContext) =>
  workflowsSwitchFor({
    db: ctx.db,
    files: ctx.files,
    codeLocked: ctx.codeLocked,
    writable: ctx.writable,
    requests: () => ctx.workspaceRequests,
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

/** The site's definitions, and where they are. */
const placeOf = ({ files }: ApprovalsApiContext): DefinitionDirs => ({
  schemaDir: files.schemaDir,
  componentsDir: componentsDirOf(files),
})
const loadedOf = (ctx: ApprovalsApiContext) => {
  const { schemaDir, componentsDir } = placeOf(ctx)
  return loadSchemaDirectory(schemaDir, { componentsDir })
}

/** Story 1228: the other workflows' files as Settings has them, before one is changed. */
const levelFor = async (ctx: ApprovalsApiContext) => {
  if (readOnlyBecause(ctx)) return
  const { componentsDir } = placeOf(ctx)
  if ((await workflowTextsAhead(ctx.db, loadedOf(ctx), componentsDir)).length === 0) return
  const done = await savedWhole(ctx.db, ctx.files, async (tx, on = ctx.files) => {
    await bringWorkflowsLevel(tx, on.schemaDir, componentsDirOf(on))
    return { ok: true as const }
  })
  if (!done.ok) throw new ApprovalRefused(done.reason, 409)
}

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

/** What saving a changed workflow would do to the workspaces waiting under it. */
async function changePreview(ctx: ApprovalsApiContext, workflow: SchemaWorkflow) {
  const id = workflow.key ?? workflow.alias
  const stored = (await ctx.approvals.workflows()).find(
    (s) => (s.workflow.key ?? s.workflow.alias) === id,
  )
  const version = workflowVersion(workflow)
  if (stored && stored.version === version) return []
  return (await waitingWorkspaces(ctx.db, id)).map((w) => ({ ...w, outcome: workflow.onChange }))
}

/** What deleting a workflow would do: its waiting requests are withdrawn. */
async function removalPreview(ctx: ApprovalsApiContext, alias: string) {
  const stored = (await ctx.approvals.workflows()).find((s) => s.workflow.alias === alias)
  if (!stored) return []
  const id = stored.workflow.key ?? stored.workflow.alias
  return (await waitingWorkspaces(ctx.db, id)).map((w) => ({ ...w, outcome: 'withdraw' as const }))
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

interface Call {
  request: Request
  ctx: ApprovalsApiContext
}

const bodyOf = async (request: Request) =>
  (await request.json().catch(() => ({}))) as Record<string, unknown>
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const mayNotRead = () =>
  json({ ok: false, message: 'You do not have access to set up workflows.' }, 403)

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
    const accept = Array.isArray(b.accept) ? b.accept.map(String) : []
    if (text(b.workflow))
      await found.requests.decide(ctx.principal, found.workspace, verb, {
        workflow: text(b.workflow),
        ...(note ? { note } : {}),
        hold: b.hold === true,
        accept,
      })
    else
      await found.requests.decideMine(
        ctx.principal,
        found.workspace,
        verb,
        note,
        b.hold === true,
        accept,
      )
    return json({ ok: true, ...(await found.requests.inFull(ctx.principal, key as string)) })
  }

/** The Approvals API's routes, below `approvals/`. */
export const approvalsRoutes = routeTable<Call>([
  // Story 692: the workflows covering a page, for its Info tab.
  read('covering/:key', async ({ ctx }, { key }) => {
    const workflows = await ctx.approvals.coveringPage(ctx.principal, key as string)
    const names = new Map(
      (await new UserGroupRepository(ctx.db).all()).map((g) => [g.alias, g.name] as const),
    )
    return json({
      workflows: workflows.map((w) => ({
        alias: w.alias,
        name: w.name,
        stages: w.stages.map((s) => ({
          alias: s.alias,
          name: s.name ?? s.alias,
          next: s.next,
          ...(s.position ? { position: s.position } : {}),
          approvers: s.approvers.map((alias) => ({ alias, name: names.get(alias) ?? alias })),
        })),
      })),
      mayDesign: mayChangeWorkflows(ctx.principal),
    })
  }),
  // Story 666: a workspace's request, by its key, each item marked, approved or sent back whole.
  read('workspace/:key', async ({ ctx }, { key }) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    return json({ ok: true, ...(await found.requests.inFull(ctx.principal, key as string)) })
  }),
  // Story 842: the pages one thing to accept takes something from: `?item=<id>&skip=&take=`.
  read('workspace/:key/losing', async ({ request, ctx }, { key }) => {
    const found = await requestWorkspace(ctx, key as string)
    if (found instanceof Response) return found
    const asked = losingAsked(new URL(request.url))
    if (typeof asked === 'string') return json({ ok: false, message: asked }, 400)
    return json(await found.requests.losing(ctx.principal, found.workspace, asked))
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
        ...(text(b.accept) ? { accept: text(b.accept) } : {}),
      })),
    })
  }),
  write('POST', 'workspace/:key/approve', 'allowed', workspaceDecide('approve')),
  write('POST', 'workspace/:key/send-back', 'allowed', workspaceDecide('send-back')),
  // Whether the Inbox's approvals say a workflow is set up.
  read('active', async ({ ctx }) => {
    // Story 687: off, nothing of approvals is shown, as if none had been set up.
    if (!(await readWorkflowsSwitch(ctx.db)).on)
      return json({ active: false, workflows: 0, mayDesign: mayChangeWorkflows(ctx.principal) })
    const workflows = (await ctx.approvals.workflows()).length
    return json({ active: workflows > 0, workflows, mayDesign: mayChangeWorkflows(ctx.principal) })
  }),
  read('workflows', async ({ ctx }) => {
    if (!mayReadWorkflows(ctx.principal)) return mayNotRead()
    const loaded = loadedOf(ctx)
    const folderIn = (file: string | undefined) =>
      file ? folderOf(placeOf(ctx).componentsDir, 'workflows', file) : ''
    // Story 693: how many workspaces each holds, for administrators only.
    const held = ctx.principal.isAdmin ? await inProgressOf(ctx) : undefined
    const count = (alias: string) =>
      held ? { inProgress: held.filter((w) => w.workflow.alias === alias).length } : {}
    return json({
      items: (await readAllWorkflows(ctx.db)).map(({ workflow }) => ({
        ...workflow,
        folder: folderIn(loaded.files.get(`workflow:${workflow.alias}`)),
        ...count(workflow.alias),
      })),
      folders: foldersIn(placeOf(ctx).componentsDir, 'workflows'),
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
  } catch (thrown) {
    const error = asRequestRefused(thrown)
    if (error instanceof ApprovalRefused)
      return json(
        {
          ok: false,
          message: error.message,
          ...(error.changed ? { changed: true } : {}),
          ...(error instanceof RequestRefused && error.items.length > 0
            ? { items: error.items }
            : {}),
        },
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
  if (!mayReadWorkflows(ctx.principal)) return mayNotRead()
  if (!['DELETE', 'PUT', 'POST'].includes(request.method)) return undefined
  const asked = (await bodyOf(request)) ?? {}
  const design = () => designed(ctx, request.method, alias, asked, preview)
  return preview ? design() : oneAtATime(ctx.db, design)
}

async function designed(
  ctx: ApprovalsApiContext,
  method: string,
  alias: string,
  b: Record<string, unknown>,
  preview: boolean,
): Promise<Response> {
  if (!preview) await levelFor(ctx)
  const { componentsDir } = placeOf(ctx)
  const here = loadedOf(ctx).files.get(`workflow:${alias}`)
  const file = here ?? join(componentsDir, WORKFLOWS_DIR, `${alias}.ts`)
  if (method === 'DELETE') {
    if (preview) return json({ ok: true, affected: await removalPreview(ctx, alias) })
    if (readOnlyBecause(ctx)) return readOnly(ctx)
    if (!existsSync(file)) return json({ ok: false, message: 'There is no such workflow.' }, 404)
    const accepted = Array.isArray(b.accept) ? b.accept.map(String) : []
    const findings = await removalFindings(ctx, alias, accepted)
    if (findings.length > 0)
      return json({ ok: false, message: findings.map((f) => f.says).join(' '), findings }, 409)
    const report = await changeWorkflows(
      ctx.db,
      ctx.files,
    )((copy) => rmSync(inCopy(placeOf(ctx), copy, file), { force: true }))
    return json({ ok: true, report })
  }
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
  const root = join(componentsDir, WORKFLOWS_DIR)
  const named = nameFolder(here ? '' : (b.folder ?? ''), foldersOnDisk(root))
  if (!named.ok) return json({ ok: false, message: named.message }, 400)
  const dir = here ? dirname(here) : join(root, named.path)
  const target = join(dir, `${given.alias}.ts`)
  const shown = `components/${relative(componentsDir, target).split(sep).join('/')}`
  const lacks = workflowPartProblems(given, shown)
  if (lacks.length > 0)
    return json({ ok: false, message: problemsSaid(lacks), problems: lacks }, 400)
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
  const affected = await changePreview(ctx, workflow)
  if (preview) return json({ ok: true, affected })
  if (readOnlyBecause(ctx)) return readOnly(ctx)
  const report = await changeWorkflows(
    ctx.db,
    ctx.files,
  )((copy) => {
    const at = (path: string) => inCopy(placeOf(ctx), copy, path)
    mkdirSync(at(dir), { recursive: true })
    // A renamed workflow leaves its old file behind otherwise.
    if (file !== target) rmSync(at(file), { force: true })
    writeFileSync(at(target), text, 'utf8')
  })
  return json({ ok: true, affected, report })
}

/** A workflow's file, as Settings has it where the site runs on older ones (story 1228). */
async function sourceInSettings(ctx: ApprovalsApiContext, alias: string) {
  const loaded = loadedOf(ctx)
  const { schemaDir, componentsDir } = placeOf(ctx)
  const ahead = await workflowTextsAhead(ctx.db, loaded, componentsDir)
  const found = ahead.find((w) => w.alias === alias)
  if (!found) return definitionSource(schemaDir, loaded, `workflow:${alias}`)
  if (found.text === null) return undefined
  const path = relative(dirname(schemaDir), found.file).replaceAll('\\', '/')
  return { path, language: 'typescript' as const, content: found.text }
}

/** A workflow's file as its Source tab shows it, and that tab's save (story 503). */
async function workflowSource(
  ctx: ApprovalsApiContext,
  alias: string,
  request: Request,
): Promise<Response | undefined> {
  const key = `workflow:${alias}`
  const source = await sourceInSettings(ctx, alias)
  if (!source) return json({ ok: false, message: 'There is no such workflow.' }, 404)
  const editable = readOnlyBecause(ctx) === null
  if (request.method === 'GET') return json({ ok: true, source, editable })
  if (request.method !== 'PUT') return undefined
  if (!editable) return json({ ok: false, message: 'This workflow cannot be changed here.' }, 403)
  const { content } = (await request.json().catch(() => ({}))) as { content?: unknown }
  const saved = await saveDefinitionSource({
    key,
    content,
    check: async (loaded) => {
      const workflow = (loaded.set.workflows ?? []).find((w) => w.alias === alias)
      const groups = new Set((await new UserGroupRepository(ctx.db).all()).map((g) => g.alias))
      const unknown = workflow?.stages.flatMap((s) => s.approvers).find((a) => !groups.has(a))
      return unknown ? `There is no user group "${unknown}".` : undefined
    },
    change: changeWorkflows(ctx.db, ctx.files),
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
