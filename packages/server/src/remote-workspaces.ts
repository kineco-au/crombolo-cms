/**
 * The remote protocol's workspace routes (stories 380, 386): a host merging one, and
 * the command line working in them. `workspaces` lists and opens; `workspaces/{key}`
 * and what is under it (members, diff, update, conflicts, files, check, pages, errors,
 * render, open, links, publish) are the workspace routes' own, at the `content` level,
 * as the person, by the same rules as the back office.
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { PublishRequests } from './publish-requests.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import type { WorkspaceRequests } from './workspace-requests.ts'
import { LOCKED_CODE, lockedRefusal } from './workspaces.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
  /** Each conflict with one scheduled before it (story 789). */
  conflicts?: unknown[]
  /** The times that would go with a release (story 790). */
  times?: unknown[]
}

export interface WorkspaceRouteOptions {
  /** The workspace routes, as `<plugin>/api/workspaces` answers them. */
  workspaces: () =>
    | {
        handle(
          request: Request,
          principal: Principal,
          rest: string,
          client: { ipAddress: string | null; forwardedFor: string | null },
        ): Promise<Response>
        /** Story 790: the workspaces that go live together. */
        releaseRoutes?: {
          handle(request: Request, principal: Principal, rest: string): Promise<Response>
        }
        /** Story 664: workspaces sent for approval, decided through the approval routes. */
        requests?: WorkspaceRequests
        /** Story 1138: those requested, for the inbox. */
        asking?: PublishRequests
        /** Story 785: one publishing action in one request. */
        publishing?(
          request: Request,
          principal: Principal,
          action: string,
          client: { ipAddress: string | null; forwardedFor: string | null; source?: 'cli' },
        ): Promise<Response>
      }
    | undefined
  problem(status: number, body: Problem): Response
  atLeast(level: 'content'): boolean
  notAtLevel(level: 'content', what: string): Response
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

const PUBLISH_PATH = /^workspaces\/([0-9a-f-]{36})\/publish$/i

const CODES: Record<number, string> = { 403: 'forbidden', 409: 'conflict', 410: 'gone' }

export function createWorkspaceRoutes(options: WorkspaceRouteOptions) {
  /** An answer of the back office's own routes, its refusal as the protocol gives one. */
  const said = async (answered: Response, title: string): Promise<Response> => {
    if (answered.ok || answered.status === 204) return answered
    const body = (await answered.json().catch(() => ({}))) as {
      message?: string
      code?: string
      editedAt?: string
      blockers?: string[]
      refusals?: string[]
      conflicts?: unknown[]
      times?: unknown[]
    }
    if (body.code === LOCKED_CODE) return lockedRefusal(body.editedAt)
    const items = body.blockers ?? body.refusals
    return options.problem(answered.status, {
      code: CODES[answered.status] ?? 'refused',
      title: body.message ?? title,
      ...(items ? { items } : {}),
      ...(body.conflicts ? { conflicts: body.conflicts } : {}),
      ...(body.times ? { times: body.times } : {}),
    })
  }

  const routes = routeTable<RemoteContext>([
    // Story 785: what the command line before 0.118.0 asks in a dry run straight to Main, in one request. Classified inside.
    any('publishing/:action', 'allowed', async ({ request, principal }, { action }) => {
      const publishing = options.workspaces()?.publishing
      if (!publishing || !action) return undefined
      if (!options.atLeast('content')) return options.notAtLevel('content', 'publishing')
      // A workspace is a deploy's to publish; a page is a person's.
      if (principal.ci && action !== 'workspace')
        return options.problem(403, {
          code: 'needs-person',
          title: 'Changing content needs a person',
          detail: 'Sign in as yourself: CI cannot do this.',
        })
      return publishing(request, principal, action, {
        ipAddress: null,
        forwardedFor: null,
        source: 'cli',
      })
    }),
    // classified inside workspaces.ts: merging a staged change is how a locked site takes one
    any('workspaces/*rest', 'allowed', async ({ request, principal }, { rest }) => {
      const workspaceRoutes = options.workspaces()
      if (!workspaceRoutes) return undefined
      const what = rest ? `workspaces/${rest}` : 'workspaces'
      const key = what.match(PUBLISH_PATH)?.[1]
      if (!options.atLeast('content'))
        return options.notAtLevel('content', key ? 'publishing a workspace' : 'workspaces')
      const answered = await workspaceRoutes.handle(request, principal, `/${rest ?? ''}`, {
        ipAddress: null,
        forwardedFor: null,
      })
      return said(answered, key ? 'The workspace cannot be published' : 'It was refused')
    }),
    // Story 790: classified inside release-routes.ts, by the same rule.
    any('releases/*rest', 'allowed', async ({ request, principal }, { rest }) => {
      const releases = options.workspaces()?.releaseRoutes
      if (!releases) return undefined
      if (!options.atLeast('content')) return options.notAtLevel('content', 'releases')
      return said(await releases.handle(request, principal, `/${rest ?? ''}`), 'It was refused')
    }),
  ])

  return {
    capabilities(): string[] {
      return options.atLeast('content') && options.workspaces()
        ? [
            'publish-requests',
            'releases',
            'workspace-publish',
            'workspace-schedules',
            'workspace-until',
            'workspaces',
          ]
        : []
    },

    routes,

    /** Answers the route, or undefined when `what` is not it. */
    handle(request: Request, principal: Principal, what: string): Promise<Response | undefined> {
      return routes.handle(
        request,
        what,
        { request, url: new URL(request.url), principal },
        options.gate,
      )
    },
  }
}
