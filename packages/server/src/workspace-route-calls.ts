/**
 * Story 769: a request to one of a workspace's own routes, answered in the workspace's process.
 * The node finds the route, settles who may call it and times it, as for one of Main's; the
 * process runs its handler. docs/workspaces.md, "Its routes".
 */
import {
  type CookieOptions,
  type InterceptedOperation,
  isOutcome,
  Ok,
  type RouteMethod,
  type RouteOptions,
  refuseAfterAnswer,
} from '@crombolo/common'
import type { RequestMember, SiteServices } from '@crombolo/render'
import { refuseHeadersAfter } from './after.ts'
import { requestCookies } from './middleware.ts'
import type { DeclaredRoute } from './routes.ts'
import {
  type Bodies,
  type CrossedAnswer,
  type CrossedRequest,
  offerAnswer,
  receivedRequest,
} from './workspace-streams.ts'

/** One of a workspace's routes, as the node is told of it. */
export interface PlainRoute {
  file: string
  name: string
  path: string
  options: RouteOptions
  methods: RouteMethod[]
}

export const plainRoute = ({ route, file = '', name = '' }: DeclaredRoute): PlainRoute => ({
  file,
  name,
  path: route.path,
  options: route.options,
  methods: Object.keys(route.handlers) as RouteMethod[],
})

/** Node to process: run a route's handler. */
export interface ChildRoute {
  type: 'route'
  id: number
  /** The generation the node read the route from, with its file and name in it. */
  generation: string
  file: string
  name: string
  /** The method whose handler answers: `GET` for a `HEAD` with none of its own. */
  handler: RouteMethod
  params: Record<string, string>
  request: CrossedRequest & { address?: string; host?: string }
  member?: RequestMember
  preview: boolean
  /** The workspace's name. */
  workspace: string
  revision: string
}

/** Node to process: the visitor has left, or the route's answer is over or out of time. */
export interface ChildRouteCut {
  type: 'route-cut'
  id: number
  left: boolean
  why: string
}

/** Process to node: what the handler answered, before any of its body. */
export interface ChildRouted {
  type: 'routed'
  id: number
  /** `missing`: the process no longer has the route the node read. */
  status: 'missing' | 'outcome' | 'response' | 'error'
  outcome?: {
    status: number
    message?: string
    errors?: Array<{ field: string; message: string }>
    location?: string
  }
  response?: CrossedAnswer
  error?: string
  /** Where it was thrown, for the log. */
  stack?: string
  cookies?: Array<[string, string, CookieOptions]>
  intercepted?: InterceptedOperation[]
}

/** Process to node: its answer has been sent whole, or given up, and its code has ended. */
export interface ChildRouteOver {
  type: 'route-over'
  id: number
  /** What was intercepted as its body was sent. */
  intercepted?: InterceptedOperation[]
}

/** Process to node: a cut has been heard, so the process is not stuck. */
export interface ChildRouteHeard {
  type: 'route-heard'
  id: number
}

const ANSWERED = 'The answer has been sent.'

/** The process's side: `scoped` runs the handler with the request's place, services and `after()`. */
export function createChildRoutes(options: {
  bodies: Bodies
  send: (message: ChildRouted | ChildRouteOver | ChildRouteHeard) => void
  /** The route asked for, and what its code runs in; undefined once it is gone. */
  prepare(
    message: ChildRoute,
    intercepted: InterceptedOperation[],
  ): Promise<
    | {
        route: DeclaredRoute
        site: () => SiteServices
        scoped: (run: () => Promise<void>) => Promise<void>
      }
    | undefined
  >
}) {
  const { bodies, send } = options
  const running = new Map<number, (cut: ChildRouteCut) => void>()

  async function run(message: ChildRoute): Promise<void> {
    const { id } = message
    const left = new AbortController()
    const ended = new AbortController()
    const { request, body } = receivedRequest(bodies, message.request, left.signal)
    let answering: { stop(why: string): void } | undefined
    let cutOff: string | undefined
    running.set(id, ({ left: gone, why }) => {
      cutOff = why
      body?.stop(why)
      answering?.stop(why)
      ;(gone ? left : ended).abort(new Error(why))
      send({ type: 'route-heard', id })
    })
    const intercepted: InterceptedOperation[] = []
    const cookies: Array<[string, string, CookieOptions]> = []
    let told = 0
    let answered = false
    const answer = (said: Omit<ChildRouted, 'type' | 'id'>) => {
      answered = true
      told = intercepted.length
      send({
        type: 'routed',
        id,
        cookies,
        ...said,
        ...(told > 0 ? { intercepted: [...intercepted] } : {}),
      })
    }
    try {
      const ready = await options.prepare(message, intercepted)
      const handler = ready?.route.route.handlers[message.handler]
      if (!ready || !handler) return answer({ status: 'missing' })
      const context = {
        params: message.params,
        url: new URL(message.request.url),
        cookies: requestCookies(request),
        setCookie: (name: string, value: string, given: CookieOptions = {}) => {
          refuseAfterAnswer('setCookie()')
          cookies.push([name, value, given])
        },
        site: ready.site,
        member: async () => message.member,
        signal: AbortSignal.any([left.signal, ended.signal]),
      }
      await ready.scoped(async () => {
        let result: unknown
        try {
          result = await handler(request, context as never)
        } catch (error) {
          if (!isOutcome(error)) throw error
          result = error
        }
        if (isOutcome(result)) {
          const { status, message: said, errors, location } = result
          return answer({
            status: 'outcome',
            outcome: {
              status,
              ...(said !== undefined ? { message: said } : {}),
              ...(errors.length > 0 ? { errors: [...errors] } : {}),
              ...(location !== undefined ? { location } : {}),
            },
          })
        }
        const response = result instanceof Ok ? Response.json(result.value) : result
        if (!(response instanceof Response))
          throw new Error(
            `the site's ${message.request.method} ${ready.route.route.path} answered with neither a Response nor a Result.`,
          )
        const offered = offerAnswer(bodies, response)
        answering = offered.body
        refuseHeadersAfter(response)
        answer({ status: 'response', response: offered.crossed })
        if (cutOff !== undefined) offered.body?.stop(cutOff)
        // Held open: its body may call `after()` and the site's services as it is read.
        await offered.body?.sent
      })
    } catch (error) {
      if (!answered)
        answer({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
          ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
        })
    } finally {
      running.delete(id)
      ended.abort(new Error(ANSWERED))
      body?.stop(ANSWERED)
      const later = intercepted.slice(told)
      send({ type: 'route-over', id, ...(later.length > 0 ? { intercepted: later } : {}) })
    }
  }

  return {
    run,
    cut(message: ChildRouteCut): void {
      const heard = running.get(message.id)
      if (heard) heard(message)
      else send({ type: 'route-heard', id: message.id })
    },
  }
}
