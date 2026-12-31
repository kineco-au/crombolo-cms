/**
 * A release's routes (story 790), at `<plugin>/api/releases` and the remote protocol's `releases`,
 * by the rules of `releases.ts`. docs/workspaces.md, "Releases".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { WorkspaceMergeOutcome } from '@crombolo/content'
import { mainWriter, workBegins } from '@crombolo/data'
import { ApprovalRefused } from './approvals.ts'
import { type ReleasesService, TimesInTheWay } from './releases.ts'
import { type Gate, type Params, read, routeTable, write } from './route-table.ts'
import { ACCEPT_SCHEDULED } from './scheduled-in-main.ts'
import { asRequestRefused } from './workspace-requests.ts'

interface Call {
  request: Request
  principal: Principal
  refusal: Response | undefined
  body(): Promise<Record<string, unknown>>
}

export interface ReleaseRoutesOptions {
  releases: ReleasesService
  /** Why this person has no releases here at all, if they have not. */
  refusal(principal: Principal): Response | undefined
  /** A refusal of a workspace's request or time, as its own routes answer it. */
  requestRefused(error: unknown): Response
  publishedAs(outcome: Extract<WorkspaceMergeOutcome, { ok: true }>): object
  timeAsked(asked: Record<string, unknown>): Date | Response | undefined
  answersAsked(given: unknown): Record<string, 'mine' | 'theirs'> | Response | undefined
  gate?: Gate
}

const json = (body: unknown, status = 200) => Response.json(body, { status })
const refused = (message: string, status: number) => json({ message }, status)

const strings = (given: unknown): string[] =>
  Array.isArray(given) ? given.filter((one): one is string => typeof one === 'string') : []

/** How many of what was published are answered at once. */
const PUBLISHED_PAGE = 25

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `{ <conflict>: <workspace> }`, or a refusal for what is not that. */
const settleAsked = (given: unknown): Record<string, string> | Response | undefined => {
  if (given === undefined || given === null) return undefined
  return typeof given === 'object' &&
    !Array.isArray(given) &&
    Object.values(given).every((take) => typeof take === 'string' && UUID.test(take))
    ? (given as Record<string, string>)
    : refused('Settle each conflict with the workspace whose value is taken.', 400)
}

export function createReleaseRoutes(options: ReleaseRoutesOptions) {
  const { releases } = options

  const guarded =
    (handle: (call: Call, params: Params) => Promise<Response | undefined>) =>
    async (call: Call, params: Params): Promise<Response | undefined> => {
      if (call.refusal) return call.refusal
      if (params.key !== undefined && !UUID.test(params.key))
        return refused('There is no such release.', 404)
      try {
        return await handle(call, params)
      } catch (thrown) {
        const error = asRequestRefused(thrown)
        if (error instanceof TimesInTheWay)
          return json({ message: error.message, times: error.times }, error.status)
        if (error instanceof ApprovalRefused) return options.requestRefused(error)
        throw error
      }
    }

  /** The workspaces a request names, and what it settles between them. */
  const asksOf = (asked: Record<string, unknown>) => {
    const settle = settleAsked(asked.settle)
    if (settle instanceof Response) return settle
    const named = strings(asked.workspaces)
    if (named.some((key) => !UUID.test(key))) return refused('There is no such workspace.', 404)
    return {
      workspaces: named,
      ...(settle ? { settle } : {}),
      ...(asked.dropTimes === true ? { dropTimes: true } : {}),
    }
  }

  const routes = routeTable<Call>([
    read(
      '',
      guarded(async ({ request, principal }) => {
        const limit = Number(new URL(request.url).searchParams.get('published') ?? '')
        return json(
          await releases.list(principal, Number.isInteger(limit) && limit > 0 ? limit : undefined),
        )
      }),
    ),
    // Story 791: what is scheduled, workspaces among it; how much of it is stuck; what was published.
    read(
      'coming-up',
      guarded(async ({ principal }) => json(await releases.listing.comingUp(principal))),
    ),
    read(
      'stuck',
      guarded(async ({ principal }) => json(await releases.listing.stuck(principal))),
    ),
    read(
      'published',
      guarded(async ({ request, principal }) => {
        const asked = new URL(request.url).searchParams
        const number = (name: string, otherwise: number) => {
          const given = Number(asked.get(name) ?? Number.NaN)
          return Number.isInteger(given) && given >= 0 ? given : otherwise
        }
        const take = Math.min(Math.max(number('take', PUBLISHED_PAGE), 1), 100)
        return json(await releases.listing.published(principal, number('skip', 0), take))
      }),
    ),
    // Those someone may put in one, for the list to tick.
    read(
      'workspaces',
      guarded(async ({ principal }) => json({ items: await releases.candidates(principal) })),
    ),
    // `check` says what it would meet and writes nothing.
    write(
      'POST',
      '',
      'allowed',
      guarded(async ({ principal, body }) => {
        const asked = await body()
        const asks = asksOf(asked)
        if (asks instanceof Response) return asks
        const name = typeof asked.name === 'string' ? asked.name : ''
        if (asked.check === true)
          return json(await releases.look(principal, { name, workspaces: asks.workspaces }))
        return json(await releases.create(principal, { name, ...asks }), 201)
      }),
    ),
    write(
      'POST',
      'check',
      'allowed',
      guarded(async ({ principal, body }) => {
        const asks = asksOf(await body())
        return asks instanceof Response
          ? asks
          : json(await releases.look(principal, { workspaces: asks.workspaces }))
      }),
    ),
    read(
      ':key',
      guarded(async ({ principal }, { key = '' }) => json(await releases.show(key, principal))),
    ),
    write(
      'PATCH',
      ':key',
      'allowed',
      guarded(async ({ principal, body }, { key = '' }) => {
        const { name } = await body()
        return json(await releases.rename(principal, key, typeof name === 'string' ? name : ''))
      }),
    ),
    write(
      'DELETE',
      ':key',
      'allowed',
      guarded(async ({ principal }, { key = '' }) => {
        await releases.delete(principal, key)
        return new Response(null, { status: 204 })
      }),
    ),
    write(
      'POST',
      ':key/workspaces',
      'allowed',
      guarded(async ({ principal, body }, { key = '' }) => {
        const asked = await body()
        const asks = asksOf(asked)
        if (asks instanceof Response) return asks
        if (asks.workspaces.length === 0) return refused('Name the workspaces to add.', 400)
        return asked.check === true
          ? json(await releases.look(principal, { workspaces: asks.workspaces, into: key }))
          : json(await releases.add(principal, key, asks))
      }),
    ),
    write(
      'DELETE',
      ':key/workspaces/:workspace',
      'allowed',
      guarded(async ({ principal }, { key = '', workspace = '' }) =>
        UUID.test(workspace)
          ? json(await releases.remove(principal, key, workspace))
          : refused('There is no such workspace.', 404),
      ),
    ),
    write(
      'POST',
      ':key/settle',
      'allowed',
      guarded(async ({ principal, body }, { key = '' }) => {
        const settle = settleAsked((await body()).settle)
        if (settle instanceof Response) return settle
        return json(await releases.settle(principal, key, settle ?? {}))
      }),
    ),
    // Published now, or given a time with `at`; `rehearse` only tries it out.
    write(
      'POST',
      ':key/publish',
      'allowed',
      guarded(async ({ principal, body }, { key = '' }) => {
        const asked = await body()
        const at = options.timeAsked(asked)
        if (at instanceof Response) return at
        const accept = [
          ...strings(asked.accept),
          ...(mainWriter()?.goesAhead ? [ACCEPT_SCHEDULED] : []),
        ]
        const rehearse = asked.rehearse === true
        if (!at) {
          await workBegins()
          const outcome = await releases.publish(principal, key, { accept, rehearse })
          return json(outcome?.ok ? options.publishedAs(outcome) : {})
        }
        const answers = options.answersAsked(asked.answers)
        if (answers instanceof Response) return answers
        const done = await releases.schedule(principal, key, {
          at,
          accept,
          rehearse,
          ...(answers ? { answers } : {}),
        })
        return json({
          ...(done.outcome?.ok ? options.publishedAs(done.outcome) : {}),
          rehearsed: rehearse,
          at: at.toISOString(),
          ...(done.reopened ? { reopened: done.reopened } : {}),
          release: await releases.show(key, principal),
        })
      }),
    ),
    write(
      'POST',
      ':key/unschedule',
      'allowed',
      guarded(async ({ principal }, { key = '' }) =>
        json(await releases.unschedule(principal, key)),
      ),
    ),
  ])

  return {
    routes,
    async handle(request: Request, principal: Principal, rest: string): Promise<Response> {
      const refusal = options.refusal(principal)
      const call: Call = {
        request,
        principal,
        refusal,
        body: async () =>
          ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>,
      }
      return (
        (await routes.handle(request, rest, call, options.gate)) ??
        refusal ??
        refused('There is nothing here.', 404)
      )
    },
  }
}
