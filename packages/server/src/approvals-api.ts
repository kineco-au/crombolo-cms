/**
 * The Approvals section's and the page tab's reads and actions (story 028),
 * under `<backoffice>/crombolo/api/approvals/`, and saving a workflow drawn in
 * the designer back to `schema/workflows/`. docs/workflows.md.
 *
 * A workflow is written as its file, validated against the whole set first,
 * then synced at once, so the gate follows it without a restart; the file is
 * the truth, as for forms, and a read-only schema directory refuses the save.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import type { SchemaWorkflow } from '@crombolo/core'
import {
  type ApprovalScheduleEntry,
  type Db,
  readWorkflows,
  syncWorkflows,
  UserGroupRepository,
} from '@crombolo/data'
import {
  DefinitionWriteError,
  fileNameFor,
  isExportName,
  loadSchemaDirectory,
  parseWorkflow,
  setupPlacesOf,
  setupText,
  validateWorkflows,
  workflowVersion,
  writeWorkflow,
} from '@crombolo/schema'
import { ApprovalRefused, type Approvals } from './approvals.ts'
import { folderAction, folderOf, folderPath, foldersIn } from './definition-folders.ts'
import { definitionSource, saveDefinitionSource } from './definition-source.ts'

export interface ApprovalsApiContext {
  db: Db
  approvals: Approvals
  principal: Principal
  schemaDir: string
  /** False on a deployed node with no schema store: a save would not last. */
  writable: boolean
  onChanged?: () => Promise<void>
  /** Story 392: `schemaDir` is a workspace's copy, so nothing is synced from it. */
  inWorkspace?: boolean
  /** Shared's schema folder, where a workflow kept in TypeScript is (story 503). */
  sharedSchemaDir?: string
}

/** A workspace carries workflows as TOML until story 505: one in TypeScript is Shared's to change. */
function keptInCode(ctx: ApprovalsApiContext, alias: string): Response | undefined {
  if (!ctx.inWorkspace || !ctx.sharedSchemaDir || !existsSync(ctx.sharedSchemaDir)) return undefined
  const file = loadSchemaDirectory(ctx.sharedSchemaDir).files.get(`workflow:${alias}`)
  if (!file?.endsWith('.ts')) return undefined
  return json(
    {
      ok: false,
      message: `This workflow is kept in ${relative(dirname(ctx.sharedSchemaDir), file)}, which can't be changed in a workspace yet. Change it outside the workspace.`,
    },
    409,
  )
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

/** The workflows in `schema/workflows/`, synced into the database: what the gate reads. */
export async function syncWorkflowFiles(db: Db, schemaDir: string) {
  const workflows = loadSchemaDirectory(schemaDir).set.workflows ?? []
  return syncWorkflows(
    db,
    workflows.map((workflow) => ({ workflow, version: workflowVersion(workflow) })),
  )
}

/** Shared's workflows synced from its files; a workspace's wait for its merge. */
const syncedFrom = (ctx: ApprovalsApiContext) =>
  ctx.inWorkspace ? Promise.resolve(null) : syncWorkflowFiles(ctx.db, ctx.schemaDir)

/** What saving a workflow would do to the requests in flight under it. */
/** Setting up workflows, which Structure brings (story 385). Deciding on a page is separate. */
const mayDesignWorkflows = (principal: Principal): boolean =>
  principal.isAdmin || hasSection(principal, 'structure')

async function changePreview(approvals: Approvals, principal: Principal, workflow: SchemaWorkflow) {
  const id = workflow.key ?? workflow.alias
  const stored = (await approvals.workflows()).find(
    (s) => (s.workflow.key ?? s.workflow.alias) === id,
  )
  const version = workflowVersion(workflow)
  if (stored && stored.version === version) return []
  // A scheduled request is decided already: a change leaves it alone.
  const waiting = (await approvals.inFlight(principal)).filter(
    (r) => r.state === 'waiting' && (r.workflow.key ?? r.workflow.alias) === id,
  )
  return waiting.map((r) => ({ key: r.key, page: r.nodeName, outcome: workflow.onChange }))
}

/** What deleting a workflow would do: its waiting requests are withdrawn. */
async function removalPreview(approvals: Approvals, principal: Principal, alias: string) {
  const stored = (await approvals.workflows()).find((s) => s.workflow.alias === alias)
  if (!stored) return []
  const id = stored.workflow.key ?? stored.workflow.alias
  const waiting = (await approvals.inFlight(principal)).filter(
    (r) => r.state === 'waiting' && (r.workflow.key ?? r.workflow.alias) === id,
  )
  return waiting.map((r) => ({ key: r.key, page: r.nodeName, outcome: 'withdraw' as const }))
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

export async function handleApprovalsApi(
  request: Request,
  path: string,
  ctx: ApprovalsApiContext,
): Promise<Response | undefined> {
  const { approvals, principal } = ctx
  const body = async () => (await request.json().catch(() => ({}))) as Record<string, unknown>
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  try {
    let match = /^page\/([^/]+)$/.exec(path)
    if (match && request.method === 'GET')
      return json(await approvals.forPage(principal, decodeURIComponent(match[1] as string)))

    match = /^page\/([^/]+)\/send$/.exec(path)
    if (match && request.method === 'POST') {
      const b = await body()
      const cultures = Array.isArray(b.cultures) ? b.cultures.map(String) : null
      return json(
        await approvals.send(
          principal,
          decodeURIComponent(match[1] as string),
          b.action === 'unpublish' ? 'unpublish' : 'publish',
          cultures && cultures.length > 0 ? cultures : null,
          text(b.comment),
          readSchedule(b.schedule),
        ),
      )
    }

    match = /^request\/([^/]+)\/(approve|send-back|withdraw)$/.exec(path)
    if (match && request.method === 'POST') {
      const key = decodeURIComponent(match[1] as string)
      const b = await body()
      if (match[2] === 'approve')
        return json(await approvals.approve(principal, key, text(b.stage), text(b.comment)))
      if (match[2] === 'send-back')
        return json(await approvals.sendBack(principal, key, text(b.stage), text(b.comment)))
      return json(await approvals.withdraw(principal, key))
    }

    if (path === 'waiting' && request.method === 'GET')
      return json({ items: await approvals.waitingFor(principal) })
    if (path === 'in-flight' && request.method === 'GET')
      return json({ items: await approvals.inFlight(principal) })
    if (path === 'history' && request.method === 'GET') {
      const url = new URL(request.url)
      const skip = Math.max(0, Number(url.searchParams.get('skip') ?? 0) || 0)
      const take = Math.min(100, Math.max(1, Number(url.searchParams.get('take') ?? 25) || 25))
      return json(await approvals.finished(principal, skip, take))
    }

    if (path === 'requests' && request.method === 'GET') {
      const url = new URL(request.url)
      const skip = Math.max(0, Number(url.searchParams.get('skip') ?? 0) || 0)
      const take = Math.min(100, Math.max(1, Number(url.searchParams.get('take') ?? 25) || 25))
      const flag = (name: string, otherwise: boolean) => {
        const value = url.searchParams.get(name)
        return value === null ? otherwise : value === 'true'
      }
      const include = { pending: flag('pending', true), decided: flag('decided', false) }
      return json(await approvals.requests(principal, include, skip, take))
    }

    // Whether Approvals and a page's Workflow tab show: a workflow, or a request still open.
    if (path === 'active' && request.method === 'GET') {
      const workflows = (await approvals.workflows()).length
      const active = workflows > 0 || (await approvals.inFlight(principal)).length > 0
      return json({ active, workflows, mayDesign: mayDesignWorkflows(principal) })
    }

    const folderIn = (file: string | undefined) =>
      file ? folderOf(ctx.schemaDir, 'workflows', file) : ''
    const folders = /^workflows\/(tree-folders|tree-move)$/.exec(path)
    if (folders) {
      if (!mayDesignWorkflows(principal))
        return json({ ok: false, message: 'You do not have access to set up workflows.' }, 403)
      const response = await folderAction('workflows', folders[1] as string, request, {
        schemaDir: ctx.schemaDir,
        writable: ctx.writable,
        onChanged: ctx.onChanged,
        file: (alias) => loadSchemaDirectory(ctx.schemaDir).files.get(`workflow:${alias}`),
      })
      if (response) return response
    }

    if (path === 'workflows' && request.method === 'GET') {
      const loaded = loadSchemaDirectory(ctx.schemaDir)
      return json({
        items: (ctx.inWorkspace
          ? (loaded.set.workflows ?? [])
          : (await readWorkflows(ctx.db)).map((s) => s.workflow)
        ).map((workflow) => ({
          ...workflow,
          folder: folderIn(loaded.files.get(`workflow:${workflow.alias}`)),
        })),
        folders: foldersIn(ctx.schemaDir, 'workflows'),
        readOnlyBecause: ctx.writable
          ? mayDesignWorkflows(principal)
            ? null
            : 'permission'
          : 'site',
        editable: ctx.writable && mayDesignWorkflows(principal),
        groups: (await new UserGroupRepository(ctx.db).all()).map((g) => ({
          alias: g.alias,
          name: g.name,
        })),
        contentTypes: loaded.set.contentTypes.map((t) => ({ alias: t.alias, name: t.name })),
      })
    }

    match = /^workflows\/([^/]+)\/source$/.exec(path)
    if (match) {
      if (!mayDesignWorkflows(principal))
        return json({ ok: false, message: 'You do not have access to set up workflows.' }, 403)
      return workflowSource(ctx, decodeURIComponent(match[1] as string), request)
    }

    match = /^workflows\/([^/]+)(\/preview)?$/.exec(path)
    if (match) {
      if (!mayDesignWorkflows(principal))
        return json({ ok: false, message: 'You do not have access to set up workflows.' }, 403)
      const alias = decodeURIComponent(match[1] as string)
      const inCode = request.method === 'GET' || match[2] ? undefined : keptInCode(ctx, alias)
      if (inCode) return inCode
      const here = loadSchemaDirectory(ctx.schemaDir).files.get(`workflow:${alias}`)
      const file = here ?? join(ctx.schemaDir, 'workflows', fileNameFor(alias))
      if (request.method === 'DELETE') {
        if (match[2])
          return json({ ok: true, affected: await removalPreview(approvals, principal, alias) })
        if (!ctx.writable) return readOnly()
        if (!existsSync(file))
          return json({ ok: false, message: 'There is no such workflow.' }, 404)
        rmSync(file)
        await ctx.onChanged?.()
        return json({ ok: true, report: await syncedFrom(ctx) })
      }
      if (request.method !== 'PUT' && request.method !== 'POST') return undefined
      const b = await body()
      // Through the file and the strict parser, as a hand-written one would be.
      const source = writeWorkflow(b.workflow as SchemaWorkflow)
      const parsed = parseWorkflow(`schema/workflows/${fileNameFor(alias)}`, source)
      if (!parsed.value) return json({ ok: false, problems: parsed.problems }, 400)
      const workflow = parsed.value
      const loaded = loadSchemaDirectory(ctx.schemaDir)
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
              file: `schema/workflows/${fileNameFor(workflow.alias)}`,
              path: `stage[${i}].approvers`,
              message: `there is no user group "${approver}"`,
            })
      })
      if (problems.length > 0) return json({ ok: false, problems }, 400)
      const affected = await changePreview(approvals, principal, workflow)
      if (match[2]) return json({ ok: true, affected })
      if (!ctx.writable) return readOnly()
      // It stays in its folder (story 289); a new one goes in the folder it was made in.
      const dir = here
        ? dirname(here)
        : join(ctx.schemaDir, 'workflows', folderPath(b.folder) ?? '')
      // A file in TypeScript is changed where it differs; a new one follows the types (story 503).
      const places = setupPlacesOf(loaded)
      const typescript = here
        ? here.endsWith('.ts')
        : places.typesInTypeScript && isExportName(workflow.alias)
      const target = join(dir, typescript ? `${workflow.alias}.ts` : fileNameFor(workflow.alias))
      let text = source
      if (typescript) {
        if (!isExportName(workflow.alias))
          return json(
            {
              ok: false,
              message: `"${workflow.alias}" cannot name a workflow kept in TypeScript: use letters and digits, as in policySignOff.`,
            },
            400,
          )
        try {
          const previous = here && existsSync(here) ? readFileSync(here, 'utf8') : undefined
          text = setupText(target, previous, { kind: 'workflow', workflow }, places)
        } catch (error) {
          if (error instanceof DefinitionWriteError)
            return json({ ok: false, message: error.message }, 409)
          throw error
        }
      }
      mkdirSync(dir, { recursive: true })
      // A renamed workflow leaves its old file behind otherwise.
      if (existsSync(file) && file !== target) rmSync(file)
      writeFileSync(target, text, 'utf8')
      await ctx.onChanged?.()
      return json({ ok: true, affected, report: await syncedFrom(ctx) })
    }
  } catch (error) {
    if (error instanceof ApprovalRefused)
      return json({ ok: false, message: error.message }, error.status)
    throw error
  }
  return undefined
}

/** A workflow's file as its Source tab shows it, and that tab's save (story 503). */
async function workflowSource(
  ctx: ApprovalsApiContext,
  alias: string,
  request: Request,
): Promise<Response | undefined> {
  const key = `workflow:${alias}`
  const source = definitionSource(ctx.schemaDir, loadSchemaDirectory(ctx.schemaDir), key)
  if (!source) return json({ ok: false, message: 'There is no such workflow.' }, 404)
  const editable = ctx.writable && !ctx.inWorkspace
  if (request.method === 'GET') return json({ ok: true, source, editable })
  if (request.method !== 'PUT') return undefined
  if (!editable) return json({ ok: false, message: 'This workflow cannot be changed here.' }, 403)
  const { content } = (await request.json().catch(() => ({}))) as { content?: unknown }
  const saved = await saveDefinitionSource({
    schemaDir: ctx.schemaDir,
    key,
    content,
    load: () => loadSchemaDirectory(ctx.schemaDir),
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
    by: ctx.principal.id,
  })
  return saved.ok
    ? json({ ok: true })
    : json(
        { ok: false, message: saved.message, ...(saved.line ? { line: saved.line } : {}) },
        saved.status,
      )
}

const readOnly = () =>
  json(
    {
      ok: false,
      message:
        'The schema directory is read-only on this server, so a workflow cannot be saved here. Change the file in the repository and deploy it.',
    },
    409,
  )
