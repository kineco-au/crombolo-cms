/**
 * Story 769: which routes answer on a workspace's site and in its preview: its own beside its
 * extensions', which are Main's, each under the checks a route of the live site is. Never
 * Main's own in their place. docs/workspaces.md, "Its routes".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { RouteContext, SiteRoute } from '@crombolo/common'
import { Outcome, type OutcomeStatus } from '@crombolo/core'
import type { WorkspaceScope } from '@crombolo/data'
import { type RequestMember, recordIntercepted, type SiteServices } from '@crombolo/render'
import { logger } from './logging.ts'
import type { RateLimiter } from './rate-limit.ts'
import { type DeclaredRoute, routeMatcher, SITE_ROUTE_OWNER, siteRouteProblems } from './routes.ts'
import { childAfters } from './workspace-afters.ts'
import { cannotAnswer } from './workspace-posts.ts'
import type { ProcessRoute, WorkspaceProcesses } from './workspace-processes.ts'
import type { PlainRoute } from './workspace-route-calls.ts'
import type { ServiceAnswer, ServiceCall } from './workspace-services.ts'
import type { WorkspaceSites } from './workspace-sites.ts'

const log = logger('workspaces')

type Named = WorkspaceScope & { name: string }

/** A workspace none of whose routes could be loaded. */
export const ROUTES_UNLOADED = 'its routes could not be loaded'

/** The workspace could not answer a route: said to the caller, naming it. */
export class WorkspaceSilentError extends Error {}

/** What the pipeline adds to a request for a workspace's route. */
export interface RouteFrom {
  preview: boolean
  /** The headers its code may see, and the address of whoever asked. */
  headers: Headers
  address?: string
  /** Makes a call of the site's services for the handler, whose `site()` this is. */
  serve(call: ServiceCall, site: () => SiteServices): Promise<ServiceAnswer>
}

/** What answers on a workspace's site: Main's routes, where it changed no component. */
export type WorkspaceTable =
  | { kind: 'main' }
  | { kind: 'unloaded'; why: string }
  | {
      kind: 'own'
      routes: readonly DeclaredRoute[]
      match: ReturnType<typeof routeMatcher>
      /** Its callers' counts, apart from the live site's. */
      counts: Map<string, RateLimiter>
    }

const calling = new AsyncLocalStorage<RouteFrom>()

/** Runs the pipeline for a workspace's route, its handler told who asked and from where. */
export const routeFrom = <T>(from: RouteFrom, run: () => T): T => calling.run(from, run)

/** What a workspace's process answered, as its handler's answer. */
function answerOf(workspace: string, answer: ProcessRoute): Response | Outcome {
  if (answer.type === 'rendered')
    throw new WorkspaceSilentError(cannotAnswer(workspace, answer.error ?? 'It stopped.'))
  if (answer.status === 'missing')
    throw new WorkspaceSilentError(cannotAnswer(workspace, 'Its routes have just changed.'))
  if (answer.status === 'response') return answer.response as Response
  if (answer.status === 'outcome') {
    const outcome = answer.outcome as NonNullable<typeof answer.outcome>
    return Outcome.of(outcome.status as OutcomeStatus, {
      ...(outcome.message !== undefined ? { message: outcome.message } : {}),
      errors: outcome.errors ?? [],
      ...(outcome.location !== undefined ? { location: outcome.location } : {}),
    })
  }
  const error = new Error(`In the workspace "${workspace}": ${answer.error ?? 'the route failed.'}`)
  if (answer.stack) error.stack = `In the workspace "${workspace}": ${answer.stack}`
  throw error
}

/** A route of a workspace's, whose handlers run in its process. */
function inProcess(
  processes: WorkspaceProcesses,
  workspace: Named,
  generation: string,
  revision: () => string,
  { file, name, path, options, methods }: PlainRoute,
): DeclaredRoute {
  const handler =
    (method: PlainRoute['methods'][number]) =>
    async (request: Request, context: RouteContext<SiteServices, RequestMember>) => {
      const from = calling.getStore() as RouteFrom
      const inRequest = AsyncLocalStorage.snapshot()
      const serve = (call: ServiceCall) => from.serve(call, context.site as () => SiteServices)
      const member = await context.member()
      const answer = await processes.route(
        workspace,
        {
          generation,
          file,
          name,
          handler: method,
          params: context.params,
          ...(member ? { member } : {}),
          preview: from.preview,
          workspace: workspace.name,
          revision: revision(),
        },
        {
          request,
          headers: from.headers,
          ...(from.address ? { address: from.address } : {}),
          signal: context.signal,
          // A call comes back outside the request: made in its context, so in this workspace.
          serving: (call) => inRequest(() => serve(call)),
          asked: childAfters(serve),
          intercepted: (operations) =>
            inRequest(() => {
              for (const operation of operations) recordIntercepted(operation)
            }),
        },
      )
      if (answer.type === 'routed') {
        for (const [cookie, value, given] of answer.cookies ?? [])
          context.setCookie(cookie, value, given)
        for (const operation of answer.intercepted ?? []) recordIntercepted(operation)
      }
      return answerOf(workspace.name, answer)
    }
  const route = {
    path,
    options,
    handlers: Object.fromEntries(methods.map((method) => [method, handler(method)])),
  } as unknown as SiteRoute
  return { route, owner: SITE_ROUTE_OWNER, file, name }
}

export function createWorkspaceRoutes(options: {
  sites: WorkspaceSites
  /** None where its views render on the node, as with a database in memory. */
  processes?: WorkspaceProcesses
  /** What the live site answers now, its extensions' routes among them. */
  live(): readonly DeclaredRoute[]
  /** Brings the modules a workspace has not changed to Main's now. */
  follow(workspace: WorkspaceScope): Promise<unknown>
  backOfficePath: string
}) {
  interface Kept {
    of: readonly PlainRoute[] | readonly DeclaredRoute[]
    live: readonly DeclaredRoute[]
    table: WorkspaceTable
  }
  const kept = new Map<string, Kept>()
  const countsBy = new Map<string, Map<string, RateLimiter>>()
  /** Main's routes as each workspace last followed them. */
  const followed = new Map<string, readonly DeclaredRoute[]>()
  const beside = () => options.live().filter(({ file }) => !file)

  return {
    /** The routes a workspace's site answers with now. */
    async tableOf(workspace: Named): Promise<WorkspaceTable> {
      const live = options.live()
      if (followed.get(workspace.key) !== live) {
        try {
          await options.follow({ id: workspace.id, key: workspace.key })
          followed.set(workspace.key, live)
        } catch (error) {
          log.warning('The workspace {workspace} could not follow the routes of Main: {error}', {
            workspace: workspace.name,
            error,
          })
        }
      }
      const own = await options.sites.routesOf(workspace)
      if (own === undefined) return { kind: 'main' }
      if ('unloaded' in own) {
        log.warning('The routes of the workspace {workspace} could not be loaded: {why}', {
          workspace: workspace.name,
          why: own.unloaded,
        })
        return { kind: 'unloaded', why: own.unloaded }
      }
      const before = kept.get(workspace.key)
      if (before && before.of === own.routes && before.live === live) return before.table
      const { processes } = options
      const declared: DeclaredRoute[] = own.declared
        ? [...own.declared]
        : (own.routes as readonly PlainRoute[]).map((one) =>
            inProcess(
              processes as WorkspaceProcesses,
              workspace,
              own.generation,
              () => options.sites.revisionOf(workspace.key),
              one,
            ),
          )
      const all = [...declared, ...beside()]
      const problems =
        declared.length > 0
          ? siteRouteProblems([...beside(), ...declared], options.backOfficePath)
          : []
      const counts = this.countsOf(workspace.key)
      const table: WorkspaceTable =
        problems.length > 0
          ? { kind: 'unloaded', why: problems.join('\n') }
          : { kind: 'own', routes: all, match: routeMatcher(all), counts }
      kept.set(workspace.key, { of: own.routes, live, table })
      return table
    },

    /** A workspace's counts of its callers, where it answers with Main's routes. */
    countsOf(key: string): Map<string, RateLimiter> {
      const counts = countsBy.get(key) ?? new Map()
      countsBy.set(key, counts)
      return counts
    },

    /** Forgets a workspace: it was merged or discarded. */
    forget(key: string): void {
      kept.delete(key)
      followed.delete(key)
      countsBy.delete(key)
    },

    /** Its routes, and what is wrong with them, were these files changed; nothing is kept. */
    async tryRoutes(
      workspace: Named,
      changes: ReadonlyMap<string, string | null>,
    ): Promise<{ routes: DeclaredRoute[]; problems: string[] }> {
      const { routes, problems } = (await options.sites.tryModules(workspace, changes)).routes
      return {
        routes,
        problems: [
          ...problems,
          ...(routes.length > 0
            ? siteRouteProblems([...beside(), ...routes], options.backOfficePath).filter(
                (problem) => !problems.includes(problem),
              )
            : []),
        ],
      }
    },
  }
}

export type WorkspaceRoutesTable = ReturnType<typeof createWorkspaceRoutes>

/** A route told of by a process, to be checked and listed but never run. */
export const listedOnly = ({ file, name, path, options, methods }: PlainRoute): DeclaredRoute => ({
  route: {
    path,
    options,
    handlers: Object.fromEntries(
      methods.map((method) => [
        method,
        () => {
          throw new Error('This route is only listed.')
        },
      ]),
    ),
  },
  owner: SITE_ROUTE_OWNER,
  file,
  name,
})
