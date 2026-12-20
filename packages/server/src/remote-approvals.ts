/**
 * The remote protocol's routes for page approvals (story 240): the requests listed, a page
 * sent for approval, and a request approved, sent back or withdrawn, as the Approvals
 * section does them, through the same engine and its rules. The command line runs these
 * routes on a hosted site and, in process, on a local one, so both behave alike.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type ApprovalAction,
  type ApprovalScheduleEntry,
  type Db,
  describeRefFailure,
  readAllWorkflows,
  resolveNodeRef,
  UserRepository,
  type Workspace,
} from '@crombolo/data'
import { ApprovalRefused, type Approvals, type RequestView } from './approvals.ts'
import { turnOffOf } from './approvals-api.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import type { WorkflowsSwitchApi } from './workflows-switch.ts'
import { RequestRefused, type WorkspaceRequests } from './workspace-requests.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
}

export interface ApprovalRouteOptions {
  db: Db
  approvals: Approvals
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal(): Response | undefined
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
  /** Story 664: workspaces sent for approval, where workspaces are on. */
  workspaceRequests?: () => WorkspaceRequests | undefined
  /** Story 664: where content is locked, only a staged change is decided, as it is merged. */
  lockedRefusal?: (workspace: Workspace) => Response | undefined
  /** Story 687: workflows turned off and on, the whole site's or one's. */
  workflowsSwitch?: () => WorkflowsSwitchApi | undefined
}

/** The capability a site offers these routes under; `approvals` means a push may wait. */
export const APPROVAL_REQUESTS = 'approval-requests'

/** Story 664: the capability a site offers a workspace's request under. */
export const WORKSPACE_APPROVALS = 'workspace-approvals'

/** Story 687: offered where workflows are turned off and on. */
export const WORKFLOWS_SWITCH = 'workflows-switch'

/** Story 693: offered where a workflow's route lists the workspaces in progress under it. */
export const WORKFLOW_WORKSPACES = 'workflow-workspaces'

/** Story 666: offered where a workspace's request is shown with its items, and each is marked. */
export const WORKSPACE_MARKS = 'workspace-marks'

/** Story 696: offered where a waiting workspace's choices for its merge are changed. */
export const MERGE_CHOICES = 'merge-choices'

const VERBS = ['send', 'approve', 'send-back', 'withdraw'] as const
type Verb = (typeof VERBS)[number]

const CODES: Record<number, string> = {
  400: 'invalid',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
}

const body = async (request: Request): Promise<Record<string, unknown>> => {
  const read = await request.json().catch(() => ({}))
  return read && typeof read === 'object' ? (read as Record<string, unknown>) : {}
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/** A request as the command line shows it: names beside keys. */
export interface ApprovalRequestShown {
  key: string
  page: { key: string; name: string }
  action: ApprovalAction
  cultures: string[] | null
  state: RequestView['state']
  workflow: { alias: string; name: string }
  stages: Array<RequestView['stages'][number] & { name: string; groups: string[] }>
  /** The stages waiting now. */
  waitingOn: string[]
  sentBy: { key: string; name: string }
  sentAt: string
  schedule: RequestView['schedule']
  history: Array<{
    kind: string
    stage: string | null
    by: { key: string; name: string } | null
    comment: string | null
    at: string
  }>
  can: RequestView['can']
}

export function createApprovalRoutes(options: ApprovalRouteOptions) {
  const { db, approvals, problem } = options

  /** Each request with the names of the people it names, looked up once. */
  async function shown(views: readonly RequestView[]): Promise<ApprovalRequestShown[]> {
    const keys = new Set<string>()
    for (const view of views) {
      keys.add(view.requestedBy)
      for (const step of view.history) if (step.userKey) keys.add(step.userKey)
    }
    const names = new Map(
      (await new UserRepository(db).byKeys([...keys])).map((u) => [normaliseUuid(u.key), u.name]),
    )
    const person = (key: string) => ({ key, name: names.get(normaliseUuid(key)) ?? key })
    return views.map((view) => ({
      key: view.key,
      page: { key: view.nodeKey, name: view.nodeName },
      action: view.action,
      cultures: view.cultures,
      state: view.state,
      workflow: { alias: view.workflow.alias, name: view.workflow.name },
      stages: view.stages.map((stage) => {
        const declared = view.workflow.stages.find((s) => s.alias === stage.alias)
        return {
          ...stage,
          name: declared?.name ?? stage.alias,
          groups: declared?.approvers ?? [],
        }
      }),
      waitingOn: view.stages.filter((s) => s.state === 'waiting').map((s) => s.alias),
      sentBy: person(view.requestedBy),
      sentAt: view.requestedAt,
      schedule: view.schedule,
      history: view.history.map((step) => ({
        kind: step.kind,
        stage: step.stage,
        by: step.userKey ? person(step.userKey) : null,
        comment: step.comment,
        at: step.at,
      })),
      can: view.can,
    }))
  }

  const refused = (error: unknown): Response => {
    if (!(error instanceof ApprovalRefused)) throw error
    return problem(error.status, {
      code: CODES[error.status] ?? 'refused',
      title: error.message,
      ...(error instanceof RequestRefused && error.items.length > 0 ? { items: error.items } : {}),
    })
  }

  /**
   * Story 664: a workspace's request approved or sent back, by the workspace's key or name;
   * story 676: or withdrawn by its sender.
   */
  async function decideWorkspace(
    request: Request,
    principal: Principal,
    ref: string,
    verb: 'approve' | 'send-back' | 'withdraw' | 'choose',
  ): Promise<Response> {
    const requests = options.workspaceRequests?.()
    const workspace = requests ? await requests.waitingWorkspace(ref) : undefined
    if (!requests || !workspace)
      return problem(404, {
        code: 'no-such-workspace',
        title: `No workspace called "${ref}" is waiting for approval.`,
      })
    const locked = options.lockedRefusal?.(workspace)
    if (locked) return locked
    const said = await body(request)
    try {
      if (verb === 'withdraw') return Response.json(await requests.withdraw(principal, workspace))
      // Story 696: its choices changed, by its sender or an approver at its stage now.
      if (verb === 'choose')
        return Response.json(
          await requests.choose(principal, workspace, requests.choicesAsked(said.choices)),
        )
      return Response.json(
        await requests.decide(principal, workspace, verb, {
          ...(text(said.workflow) ? { workflow: text(said.workflow) } : {}),
          ...(text(said.stage) ? { stage: text(said.stage) } : {}),
          ...(text(said.note) ? { note: text(said.note) } : {}),
        }),
      )
    } catch (error) {
      return refused(error)
    }
  }

  /** Story 666: a workspace waiting for approval, its items grouped and marked, or one marked. */
  async function onWorkspace(
    request: Request,
    principal: Principal,
    ref: string,
    marking: boolean,
  ): Promise<Response> {
    const requests = options.workspaceRequests?.()
    const workspace = requests ? await requests.waitingWorkspace(ref) : undefined
    if (!requests || !workspace)
      return problem(404, {
        code: 'no-such-workspace',
        title: `No workspace called "${ref}" is waiting for approval.`,
      })
    try {
      if (!marking) return Response.json(await requests.waitingInFull(principal, workspace))
      const said = await body(request)
      const mark = said.mark === 'accepted' || said.mark === 'rejected' ? said.mark : null
      if ((said.mark !== null && said.mark !== undefined && !mark) || !text(said.item))
        return problem(400, {
          code: 'invalid',
          title: 'Send the item, and a mark that is accepted, rejected or null',
        })
      return Response.json(
        await requests.mark(principal, workspace, {
          item: text(said.item) as string,
          mark,
          ...(text(said.note) ? { note: text(said.note) } : {}),
          ...(text(said.workflow) ? { workflow: text(said.workflow) } : {}),
        }),
      )
    } catch (error) {
      return refused(error)
    }
  }

  async function list(principal: Principal, url: URL): Promise<Response> {
    const skip = Number(url.searchParams.get('skip') ?? 0)
    const take = Number(url.searchParams.get('take') ?? 100)
    if (!Number.isInteger(skip) || skip < 0 || !Number.isInteger(take) || take < 1 || take > 100)
      return problem(400, {
        code: 'bad-query',
        title: 'skip and take are whole numbers, take 1–100',
      })
    const mine = url.searchParams.get('mine') === 'true'
    const history = url.searchParams.get('history') === 'true'
    // Story 664: the workspaces sent for approval, beside the pages.
    const workspaces = await options
      .workspaceRequests?.()
      ?.list(principal, { mine, history, skip, take })
    const beside = workspaces ? { workspaces: workspaces.items } : {}
    if (mine) {
      const items = await approvals.waitingFor(principal)
      return Response.json({ total: items.length, items: await shown(items), ...beside })
    }
    const found = history
      ? await approvals.finished(principal, skip, take)
      : await approvals.requests(principal, { pending: true, decided: false }, skip, take)
    return Response.json({ total: found.total, items: await shown(found.items), ...beside })
  }

  async function act(
    request: Request,
    principal: Principal,
    ref: string,
    verb: Verb,
  ): Promise<Response> {
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref)
    if (!resolved.ok || resolved.node.objectType !== ObjectTypes.Document)
      return problem(404, {
        code: 'not-found',
        title: resolved.ok ? `"${ref}" is not a page.` : describeRefFailure(ref, resolved),
      })
    const key = resolved.node.key
    const name = resolved.node.text ?? ref
    const said = await body(request)
    const comment = text(said.comment)
    try {
      if (verb === 'send') {
        const action: ApprovalAction = said.action === 'unpublish' ? 'unpublish' : 'publish'
        const cultures = Array.isArray(said.cultures)
          ? said.cultures.filter((c): c is string => typeof c === 'string')
          : []
        const schedule = Array.isArray(said.schedule)
          ? (said.schedule as Array<Record<string, unknown>>).map(
              (e): ApprovalScheduleEntry => ({
                culture: typeof e.culture === 'string' ? e.culture : null,
                publishTime: typeof e.publishTime === 'string' ? new Date(e.publishTime) : null,
                unpublishTime:
                  typeof e.unpublishTime === 'string' ? new Date(e.unpublishTime) : null,
              }),
            )
          : null
        const sent = await approvals.send(
          principal,
          key,
          action,
          cultures.length > 0 ? cultures : null,
          comment,
          schedule,
        )
        return Response.json((await shown([sent]))[0], { status: 201 })
      }
      const open = (await approvals.forPage(principal, key)).request
      if (!open || (open.state !== 'waiting' && open.state !== 'scheduled'))
        return problem(404, {
          code: 'not-waiting',
          title: `Nothing is waiting for approval on "${name}": a workspace is sent for approval, so name the workspace.`,
        })
      const stage = text(said.stage)
      const done =
        verb === 'approve'
          ? await approvals.approve(principal, open.key, stage, comment)
          : verb === 'send-back'
            ? await approvals.sendBack(principal, open.key, stage, comment)
            : await approvals.withdraw(principal, open.key)
      return Response.json((await shown([done]))[0])
    } catch (error) {
      return refused(error)
    }
  }

  /** Story 687: the switch read, or turned, with each waiting workspace decided. */
  async function onSwitch(
    request: Request,
    principal: Principal,
    workflow?: string,
  ): Promise<Response> {
    const sw = options.workflowsSwitch?.()
    if (!sw) return problem(404, { code: 'not-found', title: 'Workflows are not set up here.' })
    if (!principal.isAdmin && !hasSection(principal, 'settings'))
      return problem(403, {
        code: 'forbidden',
        title: 'You do not have access to set up workflows.',
      })
    try {
      if (request.method === 'GET')
        return Response.json({
          ...(await sw.state()),
          waiting: await sw.waiting(principal, workflow),
        })
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      const said = await body(request)
      const mayChange =
        principal.isAdmin || (hasSection(principal, 'settings') && hasSection(principal, 'code'))
      if (said.on === true) {
        if (workflow) await sw.oneOn(principal, workflow, mayChange)
        else await sw.allOn(principal)
        return Response.json({ ...(await sw.state()) })
      }
      const asked = turnOffOf(said)
      const done = workflow
        ? await sw.oneOff(principal, workflow, asked, mayChange)
        : await sw.allOff(principal, asked)
      return Response.json({ ...done, ...(await sw.state()) })
    } catch (error) {
      return refused(error)
    }
  }

  /** Story 693: a workflow, by its alias or name, and for an administrator its workspaces. */
  async function onWorkflow(principal: Principal, ref: string): Promise<Response> {
    if (!principal.isAdmin && !hasSection(principal, 'settings'))
      return problem(403, { code: 'forbidden', title: 'You do not have access to workflows.' })
    const wanted = ref.trim().toLowerCase()
    const found = (await readAllWorkflows(db))
      .map((s) => s.workflow)
      .find((w) => w.alias.toLowerCase() === wanted || w.name.toLowerCase() === wanted)
    if (!found)
      return problem(404, { code: 'not-found', title: `There is no workflow called "${ref}".` })
    const requests = options.workspaceRequests?.()
    return Response.json({
      workflow: { alias: found.alias, name: found.name },
      ...(principal.isAdmin
        ? {
            inProgress: requests
              ? (await requests.inProgress(principal)).filter(
                  (w) => w.workflow.alias === found.alias,
                )
              : [],
          }
        : {}),
    })
  }

  const routes = routeTable<RemoteContext>([
    any('workflows/:workflow', 'allowed', ({ request, principal }, { workflow }) =>
      request.method === 'GET'
        ? onWorkflow(principal, workflow as string)
        : new Response(null, { status: 405 }),
    ),
    any('workflows-switch', 'allowed', ({ request, principal }) => onSwitch(request, principal)),
    any('workflows-switch/:workflow', 'allowed', ({ request, principal }, { workflow }) =>
      onSwitch(request, principal, workflow as string),
    ),
    any('approvals', 'allowed', ({ request, url, principal }) => {
      if (!hasSection(principal, 'site'))
        return problem(403, { code: 'forbidden', title: 'You may not see approvals here' })
      return request.method === 'GET' ? list(principal, url) : new Response(null, { status: 405 })
    }),
    // Story 666: a workspace's request with its items grouped and marked.
    any('approvals/workspaces/:ref', 'allowed', ({ request, principal }, { ref }) => {
      if (!hasSection(principal, 'site'))
        return problem(403, { code: 'forbidden', title: 'You may not see approvals here' })
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      return onWorkspace(request, principal, ref as string, false)
    }),
    any('approvals/workspaces/:ref/:verb', 'allowed', ({ request, principal }, { ref, verb }) => {
      if (
        verb !== 'approve' &&
        verb !== 'send-back' &&
        verb !== 'withdraw' &&
        verb !== 'mark' &&
        verb !== 'choose'
      )
        return undefined
      if (!hasSection(principal, 'site'))
        return problem(403, { code: 'forbidden', title: 'You may not see approvals here' })
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      const level = options.levelRefusal()
      if (level) return level
      if (verb === 'mark') return onWorkspace(request, principal, ref as string, true)
      return decideWorkspace(request, principal, ref as string, verb)
    }),
    any('approvals/pages/:key/:verb', 'content', ({ request, principal }, { key, verb }) => {
      if (!(VERBS as readonly string[]).includes(verb as string)) return undefined
      if (!hasSection(principal, 'site'))
        return problem(403, { code: 'forbidden', title: 'You may not see approvals here' })
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      const level = options.levelRefusal()
      if (level) return level
      return act(request, principal, key as string, verb as Verb)
    }),
  ])

  return {
    get capabilities(): string[] {
      return [
        ...(options.workspaceRequests?.()
          ? [APPROVAL_REQUESTS, WORKSPACE_APPROVALS, WORKSPACE_MARKS, MERGE_CHOICES]
          : [APPROVAL_REQUESTS]),
        WORKFLOW_WORKSPACES,
        ...(options.workflowsSwitch?.() ? [WORKFLOWS_SWITCH] : []),
      ]
    },
    routes,
    /** Answers one of these routes, or undefined when `what` is none of them. */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      return routes.handle(request, what, { request, url, principal }, options.gate)
    },
  }
}
