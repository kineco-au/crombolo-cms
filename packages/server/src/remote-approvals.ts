/**
 * The remote protocol's routes for approvals (stories 240, 664): the workspaces waiting listed,
 * and one shown, marked, approved, sent back or withdrawn, as the Inbox does, through the same
 * rules; and the workflows' switch. The command line runs these routes on a hosted site and, in
 * process, on a local one, so both behave alike. No page is sent on its own (story 692).
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { type Db, readAllWorkflows, type Workspace } from '@crombolo/data'
import { ApprovalRefused } from './approvals.ts'
import { turnOffOf } from './approvals-api.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import type { WorkflowsSwitchApi } from './workflows-switch.ts'
import { losingAsked } from './workspace-loss-pages.ts'
import { asRequestRefused, RequestRefused, type WorkspaceRequests } from './workspace-requests.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
}

export interface ApprovalRouteOptions {
  db: Db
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

/** Story 787: offered where a workspace is held once approved, merged by hand or opened to change. */
export const WORKSPACE_HOLDS = 'workspace-holds'

/** Story 842: offered where a request shows what it loses, and approving accepts it. */
export const WORKSPACE_LOSSES = 'workspace-losses'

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

export function createApprovalRoutes(options: ApprovalRouteOptions) {
  const { db, problem } = options

  const notWaiting = (ref: string) =>
    problem(404, {
      code: 'no-such-workspace',
      title: `No workspace called "${ref}" is waiting for approval.`,
    })

  const refused = (thrown: unknown): Response => {
    const error = asRequestRefused(thrown)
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
    verb: 'approve' | 'send-back' | 'withdraw',
  ): Promise<Response> {
    const requests = options.workspaceRequests?.()
    const workspace = requests ? await requests.waitingWorkspace(ref) : undefined
    if (!requests || !workspace) return notWaiting(ref)
    const locked = options.lockedRefusal?.(workspace)
    if (locked) return locked
    const said = await body(request)
    try {
      if (verb === 'withdraw') return Response.json(await requests.withdraw(principal, workspace))
      return Response.json(
        await requests.decide(principal, workspace, verb, {
          ...(text(said.workflow) ? { workflow: text(said.workflow) } : {}),
          ...(text(said.stage) ? { stage: text(said.stage) } : {}),
          ...(text(said.note) ? { note: text(said.note) } : {}),
          hold: said.hold === true,
          ...(Array.isArray(said.accept)
            ? { accept: said.accept.filter((a): a is string => typeof a === 'string') }
            : {}),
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
    if (!requests || !workspace) return notWaiting(ref)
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
          ...(text(said.accept) ? { accept: text(said.accept) } : {}),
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
    const workspaces = await options
      .workspaceRequests?.()
      ?.list(principal, { mine, history, skip, take })
    return Response.json({
      total: workspaces?.total ?? 0,
      workspaces: workspaces?.items ?? [],
    })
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

  /** Story 854: Site's, and whoever a request involves; each route then checks its own request. */
  const forbidden = async (principal: Principal): Promise<Response | undefined> =>
    hasSection(principal, 'site') || (await options.workspaceRequests?.()?.involves(principal))
      ? undefined
      : problem(403, { code: 'forbidden', title: 'You may not see approvals here' })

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
    any('approvals', 'allowed', async ({ request, url, principal }) => {
      const refusal = await forbidden(principal)
      if (refusal) return refusal
      return request.method === 'GET' ? list(principal, url) : new Response(null, { status: 405 })
    }),
    // Story 666: a workspace's request with its items grouped and marked.
    any('approvals/workspaces/:ref', 'allowed', async ({ request, principal }, { ref }) => {
      const refusal = await forbidden(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      return onWorkspace(request, principal, ref as string, false)
    }),
    // Story 842: the pages one thing to accept takes something from: `?item=<id>&skip=&take=`.
    any(
      'approvals/workspaces/:ref/losing',
      'allowed',
      async ({ request, url, principal }, { ref }) => {
        const refusal = await forbidden(principal)
        if (refusal) return refusal
        if (request.method !== 'GET') return new Response(null, { status: 405 })
        const requests = options.workspaceRequests?.()
        const workspace = requests ? await requests.waitingWorkspace(ref as string) : undefined
        if (!requests || !workspace) return notWaiting(ref as string)
        const asked = losingAsked(url)
        if (typeof asked === 'string') return problem(400, { code: 'bad-query', title: asked })
        try {
          return Response.json(await requests.losing(principal, workspace, asked))
        } catch (error) {
          return refused(error)
        }
      },
    ),
    any(
      'approvals/workspaces/:ref/:verb',
      'allowed',
      async ({ request, principal }, { ref, verb }) => {
        if (verb !== 'approve' && verb !== 'send-back' && verb !== 'withdraw' && verb !== 'mark')
          return undefined
        const refusal = await forbidden(principal)
        if (refusal) return refusal
        if (request.method !== 'POST') return new Response(null, { status: 405 })
        const level = options.levelRefusal()
        if (level) return level
        if (verb === 'mark') return onWorkspace(request, principal, ref as string, true)
        return decideWorkspace(request, principal, ref as string, verb)
      },
    ),
  ])

  return {
    get capabilities(): string[] {
      return [
        ...(options.workspaceRequests?.()
          ? [
              APPROVAL_REQUESTS,
              WORKSPACE_APPROVALS,
              WORKSPACE_MARKS,
              WORKSPACE_HOLDS,
              WORKSPACE_LOSSES,
            ]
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
