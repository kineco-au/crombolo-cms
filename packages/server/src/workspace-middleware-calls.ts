/**
 * Story 771: a middleware of a workspace's, run in the workspace's process with `next()` answered
 * by the node. The node matches it, places it and times it, as one of Main's; the process runs its
 * handler. A body crosses only where the middleware reads or replaces it.
 * docs/workspaces.md, "Its middleware".
 */
import {
  defineMiddleware,
  type InterceptedOperation,
  type InterceptPlace,
  type Matcher,
  type MiddlewareContext,
  type MiddlewareStage,
} from '@crombolo/common'
import {
  type LoadedMiddleware,
  type PublishedContent,
  type PublishedNode,
  type RequestMember,
  recordIntercepted,
  type SiteServices,
} from '@crombolo/render'
import { refuseHeadersAfter } from './after.ts'
import { requestCookies } from './middleware.ts'
import type { ChildRouteHeard, ChildRouteOver } from './workspace-route-calls.ts'
import {
  type Bodies,
  type CrossedAnswer,
  type CrossedRequest,
  offerAnswer,
  offerRequest,
  type ReceivedBody,
  receivedAnswer,
  receivedRequest,
  type SentBody,
} from './workspace-streams.ts'

/** One of a workspace's middleware, as the node is told of it. */
export interface PlainMiddleware {
  file: string
  exported: string
  name: string
  stage: MiddlewareStage
  matcher?: Matcher | Matcher[]
  order?: number
}

export const plainMiddleware = ({
  file,
  exported,
  middleware: { name, stage, matcher, order },
}: LoadedMiddleware): PlainMiddleware => ({
  file,
  exported,
  name,
  stage,
  ...(matcher === undefined ? {} : { matcher }),
  ...(order === undefined ? {} : { order }),
})

/** One told of by a process, as the node lists and runs it: `handle` is what runs it there. */
export const fromPlain = (
  { file, exported, ...options }: PlainMiddleware,
  handle: LoadedMiddleware['middleware']['handle'] = () => {
    throw new Error('This middleware is only listed.')
  },
): LoadedMiddleware => ({ file, exported, middleware: defineMiddleware(options, handle) })

/** The page a middleware is given, by what the process finds it with. */
export interface CrossedPage {
  key: string
  culture: string | null
  /** The page as the visit's scratch store has it, and its address (story 726). */
  node?: PublishedNode
  url?: string
}

/** Node to process: run a middleware's handler. */
export interface ChildMiddleware {
  type: 'middleware'
  id: number
  /** The generation the node read it from, with its file and export in it. */
  generation: string
  file: string
  exported: string
  stage: MiddlewareStage
  request: CrossedRequest & { address?: string; host: string }
  page?: CrossedPage
  /** Whoever asks, whom its services act as. */
  member?: RequestMember
  preview: boolean
  place: InterceptPlace
  revision: string
  /** Story 803: what its code writes is sent. */
  logs?: true
}

/** Node to process: what one call of `next()` came to. */
export interface ChildNexted {
  type: 'middleware-nexted'
  id: number
  call: number
  answer?: CrossedAnswer
  error?: string
}

/** Node to process: the visitor has left, its time is up, or the whole answer has been sent. */
export interface ChildMiddlewareCut {
  type: 'middleware-cut'
  id: number
  left: boolean
  why: string
}

/** Process to node: its views and page are loaded, and its handler is about to run. */
export interface ChildMiddlewareReady {
  type: 'middleware-ready'
  id: number
}

/** Process to node: `next()` was called, with a request where it is not the one it was given. */
export interface ChildNext {
  type: 'middleware-next'
  id: number
  call: number
  request?: CrossedRequest
}

/** Process to node: what the handler answered. */
export interface ChildMiddled {
  type: 'middled'
  id: number
  /** `missing`: the process no longer has it; `other`: its answer was no `Response`. */
  status: 'missing' | 'response' | 'other' | 'error'
  response?: CrossedAnswer
  /** The call of `next()` whose body the answer has, unread, or whose error it threw. */
  of?: number
  error?: string
  /** Where it was thrown, for the log. */
  stack?: string
  /** It read the request's cookies. */
  personal?: true
  intercepted?: InterceptedOperation[]
}

const PASSED = 'It has been passed on.'
const ANSWERED = 'The middleware has answered.'

const headOf = ({ status, statusText, headers }: Response) => ({
  status,
  statusText,
  headers: [...headers.entries()],
})

/** What a middleware runs with in the process. */
export interface PreparedMiddleware {
  loaded: LoadedMiddleware
  site: () => SiteServices
  page?: PublishedContent
  /** Runs its handler with the request's place and `after()`. */
  scoped: (run: () => Promise<void>) => Promise<void>
}

/** The process's side. */
export function createChildMiddleware(options: {
  bodies: Bodies
  send: (
    message: ChildMiddlewareReady | ChildNext | ChildMiddled | ChildRouteOver | ChildRouteHeard,
  ) => void
  /** The middleware asked for, and what its code runs in; undefined once it is gone. */
  prepare(
    message: ChildMiddleware,
    intercepted: InterceptedOperation[],
  ): Promise<PreparedMiddleware | undefined>
}) {
  const { bodies, send } = options
  const running = new Map<
    number,
    { cut(message: ChildMiddlewareCut): void; nexted(message: ChildNexted): void }
  >()

  async function run(message: ChildMiddleware): Promise<void> {
    const { id, stage } = message
    const left = new AbortController()
    const ended = new AbortController()
    const { request, body } = receivedRequest(bodies, message.request, left.signal)
    const waiting = new Map<
      number,
      { resolve(answer: Response): void; reject(error: Error): void }
    >()
    const given = new Map<number, { response: Response; body: ReceivedBody | undefined }>()
    const thrown = new WeakMap<object, number>()
    const passed: SentBody[] = []
    let answering: SentBody | undefined
    let cutOff: string | undefined
    let calls = 0
    let passedOn = false
    let personal = false

    const stopAll = (why: string) => {
      body?.stop(why)
      answering?.stop(why)
      for (const one of passed) one.stop(why)
      for (const { reject } of waiting.values()) reject(new Error(why))
      waiting.clear()
      for (const one of given.values()) one.body?.stop(why)
    }
    running.set(id, {
      cut({ left: gone, why }) {
        cutOff = why
        stopAll(why)
        ;(gone ? left : ended).abort(new Error(why))
        send({ type: 'route-heard', id })
      },
      nexted({ call, answer, error }) {
        const one = waiting.get(call)
        waiting.delete(call)
        if (!one) {
          if (answer?.body !== undefined) bodies.refuse(answer.body, ANSWERED)
          return
        }
        if (!answer) {
          const failure = new Error(error ?? 'next() failed.')
          thrown.set(failure, call)
          return one.reject(failure)
        }
        const received = receivedAnswer(bodies, answer)
        given.set(call, received)
        one.resolve(received.response)
      },
    })

    const pass = async (changed: Request): Promise<Response> => {
      if (cutOff !== undefined) throw new Error(cutOff)
      const call = calls++
      let crossed: CrossedRequest | undefined
      // The node has the request it was given, whole for as long as nothing here has read any of it.
      if (changed === request && (passedOn || !body?.begun || request.bodyUsed)) {
        if (!passedOn && !body?.begun) body?.stop(PASSED)
        passedOn = true
      } else {
        const offered = offerRequest(bodies, changed)
        if (offered.body) passed.push(offered.body)
        crossed = offered.crossed
      }
      return new Promise<Response>((resolve, reject) => {
        waiting.set(call, { resolve, reject })
        send({ type: 'middleware-next', id, call, ...(crossed ? { request: crossed } : {}) })
      })
    }
    const next = (changed: Request = request) => {
      const answer = pass(changed)
      // One nobody waits for is ended with its middleware, and must not take the process with it.
      answer.catch(() => {})
      return answer
    }

    const intercepted: InterceptedOperation[] = []
    let told = 0
    let answered = false
    const answer = (said: Omit<ChildMiddled, 'type' | 'id'>) => {
      answered = true
      told = intercepted.length
      send({
        type: 'middled',
        id,
        ...said,
        ...(personal ? { personal } : {}),
        ...(told > 0 ? { intercepted: [...intercepted] } : {}),
      })
    }
    try {
      const ready = await options.prepare(message, intercepted)
      if (!ready) return answer({ status: 'missing' })
      const { member } = message
      const context = {
        url: new URL(request.url),
        get cookies() {
          personal = true
          return requestCookies(request)
        },
        site: ready.site,
        preview: message.preview,
        signal: AbortSignal.any([left.signal, ended.signal]),
        ...(stage === 'request' ? {} : { page: ready.page }),
        ...(stage === 'page' ? { member } : {}),
        stage,
      } as MiddlewareContext
      if (cutOff !== undefined) throw new Error(cutOff)
      send({ type: 'middleware-ready', id })
      await ready.scoped(async () => {
        const result: unknown = await ready.loaded.middleware.handle(request, next, context)
        if (!(result instanceof Response)) return answer({ status: 'other' })
        for (const [call, { response, body: from }] of given)
          if (!from?.begun && (result === response || (from && result.body === from.stream))) {
            from?.stop(PASSED)
            refuseHeadersAfter(result)
            answer({ status: 'response', of: call, response: headOf(result) })
            await Promise.all(passed.map(({ sent }) => sent))
            return
          }
        const offered = offerAnswer(bodies, result)
        answering = offered.body
        refuseHeadersAfter(result)
        answer({ status: 'response', response: offered.crossed })
        if (cutOff !== undefined) offered.body?.stop(cutOff)
        // Held open: its body may call `after()` and the site's services as it is read.
        await offered.body?.sent
        await Promise.all(passed.map(({ sent }) => sent))
      })
    } catch (error) {
      const of = typeof error === 'object' && error !== null ? thrown.get(error) : undefined
      if (!answered)
        answer({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
          ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
          ...(of === undefined ? {} : { of }),
        })
    } finally {
      cutOff ??= ANSWERED
      running.delete(id)
      ended.abort(new Error(ANSWERED))
      stopAll(ANSWERED)
      const later = intercepted.slice(told)
      send({ type: 'route-over', id, ...(later.length > 0 ? { intercepted: later } : {}) })
    }
  }

  return {
    run,
    cut(message: ChildMiddlewareCut): void {
      const one = running.get(message.id)
      if (one) one.cut(message)
      else send({ type: 'route-heard', id: message.id })
    },
    nexted(message: ChildNexted): void {
      const one = running.get(message.id)
      if (one) one.nexted(message)
      else if (message.answer?.body !== undefined) bodies.refuse(message.answer.body, ANSWERED)
    },
  }
}

// ------------------------------------------------------------------ on the node

/** What a middleware run in a process needs of the request it is run for. */
export interface MiddlewareCall {
  request: Request
  /** What follows it: the next middleware, or crombolo's own handling. */
  next(request?: Request): Promise<Response>
  /** Has a request made of the visitor's go by its address, as the visitor's own does. */
  carry(made: Request): void
  /** Told that it read the request's cookies. */
  personal(): void
}

/** The node's side of one, `tell` sending to its process. */
export function nodeMiddleware(
  id: number,
  bodies: Bodies,
  call: MiddlewareCall,
  tell: (message: ChildNexted) => void,
) {
  const offered = offerRequest(bodies, call.request)
  const answers = new Map<number, { response: Response; body: SentBody | undefined }>()
  const errors = new Map<number, unknown>()
  const arriving: ReceivedBody[] = []
  let ended: string | undefined

  return {
    /** The request as it crosses. */
    crossed: offered.crossed,

    async next({ call: number, request: crossed }: ChildNext): Promise<void> {
      if (ended !== undefined) {
        if (crossed?.body !== undefined) bodies.refuse(crossed.body, ended)
        return
      }
      let made: Request | undefined
      if (crossed) {
        const received = receivedRequest(bodies, crossed, call.request.signal)
        if (received.body) arriving.push(received.body)
        made = received.request
        call.carry(made)
      } else offered.body?.release()
      try {
        const response = await call.next(made)
        if (ended !== undefined) return void response.body?.cancel().catch(() => {})
        const { crossed: answer, body } = offerAnswer(bodies, response)
        answers.set(number, { response, body })
        tell({ type: 'middleware-nexted', id, call: number, answer })
      } catch (error) {
        if (ended !== undefined) return
        errors.set(number, error)
        tell({
          type: 'middleware-nexted',
          id,
          call: number,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    },

    /** Its answer, in the workspace's name where it failed; undefined where it was no `Response`. */
    answerOf(workspace: string, said: ChildMiddled): Response | undefined {
      if (said.personal) call.personal()
      for (const operation of said.intercepted ?? []) recordIntercepted(operation)
      if (said.status === 'missing')
        throw new Error(`The middleware of the workspace "${workspace}" has just changed.`)
      if (said.status === 'other') return undefined
      if (said.status === 'error') {
        if (said.of !== undefined && errors.has(said.of)) throw errors.get(said.of)
        const error = new Error(
          `In the workspace "${workspace}": ${said.error ?? 'the middleware failed.'}`,
        )
        if (said.stack) error.stack = `In the workspace "${workspace}": ${said.stack}`
        throw error
      }
      const crossed = said.response as CrossedAnswer
      if (said.of === undefined) {
        const received = receivedAnswer(bodies, crossed)
        if (received.body) arriving.push(received.body)
        if (ended !== undefined) received.body?.stop(ended)
        return received.response
      }
      const { response, body } = answers.get(said.of) as { response: Response; body?: SentBody }
      body?.release()
      return JSON.stringify(headOf(response)) === JSON.stringify(crossed)
        ? response
        : new Response(response.body, crossed)
    },

    /** Ends every body of it still crossing. */
    end(why: string): void {
      ended ??= why
      offered.body?.stop(why)
      for (const { body } of answers.values()) body?.stop(why)
      for (const one of arriving) one.stop(why)
    },
  }
}
