/**
 * The remote protocol's routes for background jobs (story 359): a page of the
 * site's jobs, one of them, a failed one run again and a waiting one dropped (story 751), as
 * Settings → Background jobs does, through the core the command line uses. They need the
 * Settings section; CI is refused, since these act for a person.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import type { Db } from '@crombolo/data'
import {
  BackgroundJobError,
  dropJob,
  type JobRetrier,
  jobOf,
  listJobs,
  readJobQuery,
  retryJob,
} from './background-jobs.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface BackgroundJobRouteOptions {
  db: Db
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes. */
  levelRefusal(): Response | undefined
  /** When this node began waiting for a worker that is not running, or null. */
  waitingSince?: () => string | null
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

const STATUS: Record<BackgroundJobError['kind'], [number, string]> = {
  not_found: [404, 'not-found'],
  usage: [400, 'bad-request'],
  conflict: [409, 'conflict'],
}

export function createBackgroundJobRoutes(options: BackgroundJobRouteOptions) {
  const { db, problem } = options
  const refused = (error: unknown): Response => {
    if (!(error instanceof BackgroundJobError)) throw error
    const [status, code] = STATUS[error.kind]
    return problem(status, {
      code,
      title: error.message,
      ...(error.hint ? { detail: error.hint } : {}),
    })
  }

  /** CI and those without the Settings section are refused, before anything is read. */
  const refusedTo = (principal: Principal): Response | undefined => {
    if (principal.ci)
      return problem(403, {
        code: 'ci-cannot-manage-jobs',
        title: 'Background jobs need a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    if (!hasSection(principal, 'settings'))
      return problem(403, { code: 'forbidden', title: 'You may not see background jobs here' })
    return undefined
  }

  const by = (request: Request, principal: Principal): JobRetrier => ({
    key: principal.id,
    name: principal.name,
    source: 'request',
    address: { forwardedFor: request.headers.get('x-forwarded-for') },
  })

  const routes = routeTable<RemoteContext>([
    any('background-jobs', 'allowed', async ({ request, url, principal }) => {
      const refusal = refusedTo(principal)
      if (refusal) return refusal
      try {
        if (request.method !== 'GET') return new Response(null, { status: 405 })
        const listed = await listJobs(db, readJobQuery(url.searchParams))
        return Response.json({
          total: listed.total,
          waitingSince: options.waitingSince?.() ?? null,
          items: listed.items,
        })
      } catch (error) {
        return refused(error)
      }
    }),
    any('background-jobs/:id', 'allowed', async ({ request, principal }, { id }) => {
      const refusal = refusedTo(principal)
      if (refusal) return refusal
      try {
        if (request.method !== 'GET') return new Response(null, { status: 405 })
        return Response.json(await jobOf(db, id as string))
      } catch (error) {
        return refused(error)
      }
    }),
    any('background-jobs/:id/retry', 'allowed', async ({ request, principal }, { id }) => {
      const refusal = refusedTo(principal)
      if (refusal) return refusal
      try {
        if (request.method !== 'POST') return new Response(null, { status: 405 })
        const level = options.levelRefusal()
        if (level) return level
        const done = await retryJob(db, id as string, by(request, principal))
        return Response.json({ ok: true, ...done })
      } catch (error) {
        return refused(error)
      }
    }),
    any('background-jobs/:id/drop', 'allowed', async ({ request, principal }, { id }) => {
      const refusal = refusedTo(principal)
      if (refusal) return refusal
      try {
        if (request.method !== 'POST') return new Response(null, { status: 405 })
        const level = options.levelRefusal()
        if (level) return level
        return Response.json(await dropJob(db, id as string, by(request, principal)))
      } catch (error) {
        return refused(error)
      }
    }),
  ])

  return {
    /** The capabilities these routes add to discovery. */
    capabilities: ['background-jobs', 'background-job-drops'],

    /** Whether a principal may see and retry jobs: the Settings section, as the dashboard. */
    may: (principal: Principal) => !principal.ci && hasSection(principal, 'settings'),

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
