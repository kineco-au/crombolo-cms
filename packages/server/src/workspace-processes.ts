/**
 * The processes a node runs a workspace's renders in (story 378): one for each
 * workspace that changed its views, started at its first render and given it.
 * A render that runs over its time is answered with an error naming the
 * workspace, and its process stopped; a crash is the same, and the next render
 * starts it again. A process is stopped when idle, over its memory, when its
 * workspace is merged or discarded, and, past the node's limit, the least
 * recently used. The rest of the site never waits on one.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { fileURLToPath } from 'node:url'
import type { InterceptedOperation } from '@crombolo/common'
import { Outcome, type OutcomeStatus, type SiteForms } from '@crombolo/core'
import {
  type Db,
  type DialectName,
  type NodeSchemaState,
  WorkspaceProcessRepository,
  WorkspaceRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import type {
  DeveloperRenderResult,
  ExtensionFieldsPort,
  PublishedContent,
  Renderer,
  RenderRequest,
  RenderResult,
  SiteServices,
} from '@crombolo/render'
import { linesHere, recordIntercepted, withPageStylesheet } from '@crombolo/render'
import type { CommerceCache } from './commerce-cache.ts'
import { buildWorkspaceIslands, type IslandBuilder } from './island-builds.ts'
import type { MiddlewareClock } from './middleware.ts'
import { processEndings } from './process-endings.ts'
import { scratchNodeOf } from './scratch-pages.ts'
import type {
  ChildAfter,
  ChildAfterAsker,
  ChildAfterOver,
  ChildAfterRan,
  RunChildAfter,
} from './workspace-afters.ts'
import {
  type ChildMiddled,
  type ChildMiddleware,
  type ChildMiddlewareCut,
  type ChildNext,
  type ChildNexted,
  type MiddlewareCall,
  nodeMiddleware,
} from './workspace-middleware-calls.ts'
import type {
  ChildAct,
  ChildActed,
  ChildAnswer,
  ChildAnswered,
  ChildBuilt,
  ChildInit,
  ChildRender,
  ChildTriedModules,
  ChildTryModules,
  ChildViews,
  PlainModules,
  PlainRequest,
} from './workspace-render-child.ts'
import type { ChildRoute, ChildRouteCut, ChildRouted } from './workspace-route-calls.ts'
import {
  answerService,
  type ServiceAnswer,
  type ServiceCall,
  type ServicesInit,
} from './workspace-services.ts'
import {
  type Bodies,
  createBodies,
  isBodyMessage,
  offerRequest,
  receivedAnswer,
} from './workspace-streams.ts'
import { workspaceGeneration } from './workspace-views.ts'

const CHILD = fileURLToPath(new URL('./workspace-render-child.ts', import.meta.url))

/** What a render in a workspace's process came to; `paused` when none is started for now. */
export type ProcessRender = Extract<ChildAnswer, { type: 'rendered' }> & { paused?: boolean }

/**
 * What a post to one of its actions came to (story 724): the action's answer, or, as a
 * render that did not finish says it, why its process could not answer.
 */
export type ProcessAct = ChildActed | ProcessRender

/**
 * What a request to one of its routes came to (story 769): what the handler answered, its
 * `Response` arriving as it is read; or why its process could not answer.
 */
export type ProcessRoute =
  | (Omit<ChildRouted, 'type' | 'id' | 'response'> & { type: 'routed'; response?: Response })
  | ProcessRender

/** What a request to a route needs besides the route: its signals, services and `after()`. */
export interface RouteCall {
  request: Request
  /** The request's headers, as the site's code may see them. */
  headers: Headers
  address?: string
  /** Aborted as the visitor leaves, its time runs out, or its answer has been sent. */
  signal: AbortSignal
  serving: Serve
  asked: ChildAfterAsker
  /** Told of what is intercepted once the answer has begun. */
  intercepted(operations: readonly InterceptedOperation[]): void
}

/** What a request to a middleware needs besides it: as a route's, with its clock and `next()`. */
export interface ProcessMiddlewareCall
  extends MiddlewareCall,
    Pick<RouteCall, 'address' | 'serving' | 'asked' | 'intercepted'> {
  /** The site's host, as the visitor asked for it. */
  host: string
  clock: MiddlewareClock
  /** Aborted once the whole of the request's answer has been sent. */
  sent: AbortSignal
}

/** A request to a route or a middleware which its process has not finished with. */
interface OpenRoute {
  answer(routed: ChildRouted | ChildMiddled | ProcessRender): void
  /** Its middleware is about to run. */
  ready?(): void
  /** Its middleware called `next()`. */
  next?(message: ChildNext): void
  /** The visitor has left, or its answer is over: it no longer holds the process. */
  cut: boolean
  /** Its process has not yet said it heard so. */
  unheard?: ReturnType<typeof setTimeout>
  over(): void
  intercepted: RouteCall['intercepted']
}

export const PREVIEWS_PAUSED = 'Previews are off for now'

/** A workspace's page not rendered, as the site is short of memory (story 699). */
export class PreviewsPausedError extends Error {
  constructor() {
    super(PREVIEWS_PAUSED)
  }
}

/** Makes one call of the site's services for a page. */
type Serve = (call: ServiceCall) => Promise<ServiceAnswer>
/** What answers a process asked for its views alone. */
const NO_PAGE: Serve = async () => ({
  kind: 'error',
  message: 'No page is drawn.',
  personal: false,
})

interface Running {
  workspace: WorkspaceScope & { name: string }
  proc: ReturnType<typeof Bun.spawn>
  ready: Promise<void>
  waiting: Map<
    number,
    (answer: ProcessRender | ChildActed | ChildAfterRan | ChildTriedModules) => void
  >
  /** Story 769: the requests to its routes and middleware, each until its answer has ended. */
  routes: Map<number, OpenRoute>
  bodies: Bodies
  /** The site's services for each page rendering, as whoever asked for it (story 717). */
  serving: Map<number, Serve>
  /** Story 803: where the lines of each call go, where what it is of is looked into. */
  lines: Map<number, NonNullable<ReturnType<typeof linesHere>>>
  /** Story 772: who is told of each `after()` of a request, by the request's id. */
  asking: Map<number, ChildAfterAsker>
  /** The `after()`s it keeps, which hold it from being stopped as idle. */
  afters: Set<number>
  usedAt: number
  rss: number
  /** Whether it said it was ready. */
  started: boolean
  /** Aborted as it stops, and any build of its islands with it (story 755). */
  stopped: AbortController
}

export interface WorkspaceProcessOptions {
  dialect: DialectName
  sqliteFile: string
  nodeState: NodeSchemaState
  nodeId: string
  /** The environment whose own values its pages show (story 387). */
  environment?: string
  componentsCacheDir: string
  /** Main's components. */
  componentsDir: string
  /** The site's definitions, for the member types a form may be over (story 741). */
  schemaDir: string
  /** Where the back office is, which no route may take. */
  backOfficePath: string
  /** `CROMBOLO_COMPONENT_MIDDLEWARE`: off, a middleware that cannot load holds nothing back. */
  componentMiddleware: boolean
  /** The stylesheet the pages it renders link (story 452), which the node makes. */
  stylesheet?: () => string | undefined
  /** How many run at once on this node. */
  limit: number
  idleMs: number
  memoryMb: number
  renderMs: number
  /** What its pages may ask of the site (story 717), and the shop's reads. */
  services?: ServicesInit
  shop?: CommerceCache | null
  /** What draws and checks the fields its forms have from extensions (story 750). */
  extensionFields?: ExtensionFieldsPort
  /** Story 396: told of each process started and stopped, and of each that failed. */
  reports?: WorkspaceProcessReports
  /** Story 727: the site's config gives a rule for where to intercept. */
  siteRule?: boolean
  /** The least severe event the site logs (story 803). */
  logLevel?: ChildInit['logLevel']
  /** Whether islands are built for development, unminified (story 755). */
  development?: boolean
  /** The manifest Main's pages name where Vite builds its islands. */
  viteIslands?: string
}

/** Where a node tells the site of its workspaces' processes (story 396). */
export interface WorkspaceProcessReports {
  started(workspace: { key: string }): void
  stopped(workspace: { key: string }): void
  failed(workspace: { key: string; name: string }, reason: string): void
}

export function createWorkspaceProcesses(options: WorkspaceProcessOptions) {
  const running = new Map<string, Running>()
  let next = 1
  let paused = false
  let closed = false
  const endings = processEndings()
  /** The processes building islands now. */
  const builders = new Set<IslandBuilder>()

  const pausedAnswer = (): ProcessRender => ({
    type: 'rendered',
    id: 0,
    status: 'error',
    error: PREVIEWS_PAUSED,
    paused: true,
  })

  /** Stops a workspace's process; `failed` when it crashed, hung or never came up. */
  const stop = (key: string, why: string, failed = false, rested = false) => {
    const one = running.get(key)
    if (!one) return
    running.delete(key)
    options.reports?.stopped(one.workspace)
    if (failed) options.reports?.failed(one.workspace, why)
    for (const answer of one.waiting.values())
      answer(rested ? pausedAnswer() : { type: 'rendered', id: 0, status: 'error', error: why })
    one.waiting.clear()
    for (const open of [...one.routes.values()]) {
      open.answer(
        rested ? pausedAnswer() : { type: 'rendered', id: 0, status: 'error', error: why },
      )
      open.over()
    }
    one.routes.clear()
    one.bodies.close(why)
    one.serving.clear()
    one.lines.clear()
    one.asking.clear()
    one.afters.clear()
    one.stopped.abort()
    endings.end(one.proc)
  }

  /** Once those stopped have gone, and the builds of their islands, which are killed with them. */
  const gone = async () => {
    await Promise.all([endings.gone(), ...[...builders].map((one) => one.exited)])
  }

  const sweep = () => {
    const now = Date.now()
    for (const [key, one] of running) {
      if (one.waiting.size > 0 || one.afters.size > 0) continue
      const answering = [...one.routes.values()].some((open) => !open.cut)
      if (now - one.usedAt > options.idleMs && !answering) stop(key, 'It was left idle.')
      else if (one.rss > options.memoryMb * 1024 * 1024) stop(key, 'It grew past its memory.')
    }
    while (running.size > Math.max(1, options.limit)) {
      const oldest = [...running.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt)[0]
      if (!oldest) break
      stop(oldest[0], 'Another workspace needed its place.')
    }
  }
  const timer = setInterval(sweep, 30_000)
  timer.unref?.()

  /** Has the lines of a call go to whoever looks into what it is of, if anybody does. */
  const heard = (one: Running, id: number): { logs?: true } => {
    const here = linesHere()
    if (here) one.lines.set(id, here)
    return here ? { logs: true } : {}
  }

  /** Answers a process's call, unless its page has been answered already. */
  async function serve(one: Running, message: Extract<ChildAnswer, { type: 'ask' }>) {
    const answer: ServiceAnswer = (await one.serving.get(message.id)?.({
      path: message.path,
      args: message.args,
      ...(message.scratch ? { scratch: true as const } : {}),
    })) ?? {
      kind: 'error',
      message: 'The page has been answered.',
      personal: false,
    }
    const send = (told: ServiceAnswer) =>
      one.proc.send({ type: 'answered', call: message.call, answer: told } satisfies ChildAnswered)
    try {
      send(answer)
    } catch {
      if (running.get(one.workspace.key) !== one) return
      send({
        kind: 'error',
        message: `site().${message.path.join('.')} answered something other than plain values, which a workspace that changed its views cannot show.`,
        personal: answer.personal,
      })
    }
  }

  /** Story 755: builds the islands of a generation its process has taken, which waits for them. */
  async function build(one: Running, hash: string) {
    const dir = workspaceGeneration(options.componentsCacheDir, one.workspace.key, String(hash))
    if (dir)
      await buildWorkspaceIslands({
        workspace: one.workspace,
        dir,
        development: options.development === true,
        // Within the time of the page that waits for it.
        limitMs: options.renderMs / 2,
        signal: one.stopped.signal,
        onStarted(builder) {
          builders.add(builder)
          void builder.exited.finally(() => builders.delete(builder))
        },
      })
    if (running.get(one.workspace.key) === one)
      one.proc.send({ type: 'built', hash } satisfies ChildBuilt)
  }

  /** Tells the request's own line of an `after()` its code called in the process. */
  function keepAfter(one: Running, { id, task }: { id: number; task: number }) {
    const drop = () => {
      one.afters.delete(task)
      if (running.get(one.workspace.key) === one)
        one.proc.send({ type: 'after-drop', task } satisfies ChildAfterOver)
    }
    const asked = one.asking.get(id)
    if (!asked) return drop()
    one.afters.add(task)
    asked(task, runAfter(one), drop)
  }

  /** Runs one the process keeps. Out of time, it is told so, and no longer waited for. */
  const runAfter =
    (one: Running): RunChildAfter =>
    async (task, signal, serving, asked) => {
      one.afters.delete(task)
      if (running.get(one.workspace.key) !== one)
        throw new Error(`The workspace "${one.workspace.name}" stopped before it was run.`)
      one.usedAt = Date.now()
      const id = next++
      const cut = () => {
        one.waiting.delete(id)
        one.serving.delete(id)
        one.lines.delete(id)
        one.asking.delete(id)
        if (running.get(one.workspace.key) === one)
          one.proc.send({ type: 'after-cut', id } satisfies ChildAfterOver)
      }
      signal.addEventListener('abort', cut, { once: true })
      one.serving.set(id, serving)
      heard(one, id)
      one.asking.set(id, asked)
      const answer = await new Promise<ProcessRender | ChildAfterRan>((resolve) => {
        one.waiting.set(id, resolve as never)
        one.proc.send({ type: 'after', id, task } satisfies ChildAfter)
      })
      signal.removeEventListener('abort', cut)
      return answer.type === 'after-ran'
        ? answer
        : { type: 'after-ran', id, error: answer.error ?? 'Its workspace stopped.' }
    }

  function start(workspace: WorkspaceScope & { name: string }): Running {
    let ready!: () => void
    const one: Running = {
      workspace,
      usedAt: Date.now(),
      rss: 0,
      started: false,
      stopped: new AbortController(),
      waiting: new Map(),
      serving: new Map(),
      lines: new Map(),
      asking: new Map(),
      afters: new Set(),
      routes: new Map(),
      bodies: createBodies((message) => {
        one.usedAt = Date.now()
        try {
          one.proc.send(message)
        } catch {
          // It has gone, and its bodies are ended as it is stopped.
        }
      }),
      ready: new Promise<void>((resolve) => {
        ready = resolve
      }),
      proc: Bun.spawn(['bun', CHILD], {
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: 'ignore',
        env: { ...process.env },
        ipc(message: ChildAnswer) {
          if (isBodyMessage(message)) one.bodies.take(message)
          else if (message.type === 'ready') {
            one.started = true
            ready()
          } else if (message.type === 'memory') one.rss = message.rss
          else if (message.type === 'ask') void serve(one, message).catch(() => {})
          else if (message.type === 'build') void build(one, message.hash).catch(() => {})
          else if (message.type === 'after-asked') keepAfter(one, message)
          else if (message.type === 'logged') {
            const here = one.lines.get(message.id)
            here?.recorder.absorb(message, here.middleware)
          } else if (message.type === 'middleware-ready') one.routes.get(message.id)?.ready?.()
          else if (message.type === 'middleware-next') {
            const open = one.routes.get(message.id)
            if (open) open.next?.(message)
            else if (message.request?.body !== undefined)
              one.bodies.refuse(message.request.body, 'It has been answered.')
          } else if (message.type === 'routed' || message.type === 'middled') {
            const open = one.routes.get(message.id)
            if (open) open.answer(message)
            else if (message.response?.body !== undefined)
              one.bodies.refuse(message.response.body, 'It has been answered.')
          } else if (message.type === 'route-heard') {
            clearTimeout(one.routes.get(message.id)?.unheard)
          } else if (message.type === 'route-over') {
            const open = one.routes.get(message.id)
            if (message.intercepted) open?.intercepted(message.intercepted)
            open?.over()
          } else {
            const answer = one.waiting.get(message.id)
            one.waiting.delete(message.id)
            one.serving.delete(message.id)
            one.lines.delete(message.id)
            one.asking.delete(message.id)
            answer?.(message)
          }
        },
        onExit(_proc, exitCode, signal) {
          if (running.get(workspace.key) === one)
            stop(
              workspace.key,
              `The workspace "${workspace.name}" stopped on its own (${signal ?? `exit code ${exitCode}`}).`,
              true,
            )
        },
      }),
    }
    const init: ChildInit = {
      type: 'init',
      dialect: options.dialect,
      sqliteFile: options.sqliteFile,
      workspace: { id: workspace.id, key: workspace.key },
      nodeState: options.nodeState,
      nodeId: options.nodeId,
      ...(options.environment ? { environment: options.environment } : {}),
      componentsCacheDir: options.componentsCacheDir,
      componentsDir: options.componentsDir,
      schemaDir: options.schemaDir,
      backOfficePath: options.backOfficePath,
      componentMiddleware: options.componentMiddleware,
      renderTimeoutMs: options.renderMs,
      services: options.services ?? { queries: {} },
      ...(options.siteRule ? { siteRule: true } : {}),
      ...(options.logLevel ? { logLevel: options.logLevel } : {}),
      ...(options.viteIslands ? { viteIslands: options.viteIslands } : {}),
    }
    one.proc.send(init)
    running.set(workspace.key, one)
    options.reports?.started(workspace)
    sweep()
    return one
  }

  /**
   * One page in the workspace's process, starting it if it is not running; with no page,
   * its views are brought up to date.
   */
  async function render(
    workspace: WorkspaceScope & { name: string },
    page: Omit<ChildRender, 'type' | 'id'> | undefined,
    serving: Serve,
  ): Promise<ProcessRender> {
    if (paused) return pausedAnswer()
    const one = running.get(workspace.key) ?? start(workspace)
    one.usedAt = Date.now()
    const id = next++
    const answered = new Promise<ProcessRender>((resolve) => one.waiting.set(id, resolve as never))
    one.serving.set(id, serving)
    const logs = heard(one, id)
    const limit = new Promise<ProcessRender>((resolve) => {
      const t = setTimeout(() => {
        if (!one.waiting.has(id)) return
        // Over its time: this render is answered, and its process is stopped, as failed.
        stop(
          workspace.key,
          one.started
            ? `The workspace "${workspace.name}" took longer than ${Math.round(options.renderMs / 1000)} seconds to render this page.`
            : `The workspace "${workspace.name}" did not start within ${Math.round(options.renderMs / 1000)} seconds.`,
          true,
        )
        resolve({
          type: 'rendered',
          id,
          status: 'error',
          error: `The workspace "${workspace.name}" took longer than ${Math.round(options.renderMs / 1000)} seconds to render this page.`,
        })
      }, options.renderMs)
      t.unref?.()
    })
    await Promise.race([one.ready, limit])
    if (!page) {
      if (running.get(workspace.key) === one)
        one.proc.send({ type: 'views', id } satisfies ChildViews)
      return Promise.race([answered, limit])
    }
    const message: ChildRender = {
      type: 'render',
      id,
      ...page,
      ...logs,
    }
    if (running.get(workspace.key) === one) one.proc.send(message)
    return Promise.race([answered, limit])
  }

  /**
   * Story 724: a post to one of the workspace's own actions, in its process, starting it
   * if it is not running. Its time is a render's; a process that cannot answer is
   * answered as a render that did not finish, naming the workspace.
   */
  async function act(
    workspace: WorkspaceScope & { name: string },
    post: Omit<ChildAct, 'type' | 'id'>,
    serving: Serve,
    asked?: ChildAfterAsker,
  ): Promise<ProcessAct> {
    if (paused) return pausedAnswer()
    const one = running.get(workspace.key) ?? start(workspace)
    one.usedAt = Date.now()
    const id = next++
    const answered = new Promise<ProcessAct>((resolve) => one.waiting.set(id, resolve as never))
    one.serving.set(id, serving)
    const logs = heard(one, id)
    if (asked) one.asking.set(id, asked)
    const late = (started: boolean) =>
      started
        ? `The workspace "${workspace.name}" took longer than ${Math.round(options.renderMs / 1000)} seconds to answer.`
        : `The workspace "${workspace.name}" did not start within ${Math.round(options.renderMs / 1000)} seconds.`
    const limit = new Promise<ProcessAct>((resolve) => {
      const t = setTimeout(() => {
        if (!one.waiting.has(id)) return
        const said = late(one.started)
        stop(workspace.key, said, true)
        resolve({ type: 'rendered', id, status: 'error', error: said })
      }, options.renderMs)
      t.unref?.()
    })
    await Promise.race([one.ready, limit])
    if (running.get(workspace.key) === one) {
      try {
        one.proc.send({ type: 'act', id, ...post, ...logs } satisfies ChildAct)
      } catch {
        one.waiting.delete(id)
        one.serving.delete(id)
        one.lines.delete(id)
        one.asking.delete(id)
        return {
          type: 'acted',
          id,
          status: 'error',
          error: 'The form held something that cannot be sent to the workspace.',
        }
      }
    }
    return Promise.race([answered, limit])
  }

  /** Sends it a message; one that has gone hears nothing, and is stopped as it exits. */
  const tell = (
    one: Running,
    message: ChildRoute | ChildRouteCut | ChildMiddleware | ChildMiddlewareCut | ChildNexted,
  ) => {
    try {
      one.proc.send(message)
    } catch {}
  }

  /** Waits for its process to be up, for as long as a render has; undefined once it is. */
  async function up(one: Running): Promise<ProcessRender | undefined> {
    if (one.started) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), options.renderMs)
    })
    const gone = new Promise<'gone'>((resolve) => {
      one.stopped.signal.addEventListener('abort', () => resolve('gone'), { once: true })
    })
    const came = await Promise.race([one.ready, limit, gone])
    clearTimeout(timer)
    const { key, name } = one.workspace
    if (came === 'late' && running.get(key) === one)
      stop(
        key,
        `The workspace "${name}" did not start within ${Math.round(options.renderMs / 1000)} seconds.`,
        true,
      )
    return running.get(key) === one
      ? undefined
      : {
          type: 'rendered',
          id: 0,
          status: 'error',
          error: `The workspace "${name}" stopped before it answered.`,
        }
  }

  /**
   * Story 769: a request to one of the workspace's own routes, in its process, starting it if
   * it is not running. Both bodies are streamed, each no faster than it is read. Its caller
   * times it; a process that never hears that one is over is stopped as hung.
   */
  async function route(
    workspace: WorkspaceScope & { name: string },
    asked: Omit<ChildRoute, 'type' | 'id' | 'request'>,
    call: RouteCall,
  ): Promise<ProcessRoute> {
    if (paused) return pausedAnswer()
    const one = running.get(workspace.key) ?? start(workspace)
    one.usedAt = Date.now()
    const failed = await up(one)
    if (failed) return failed
    const id = next++
    const { crossed, body } = offerRequest(one.bodies, call.request, call.headers)
    one.serving.set(id, call.serving)
    one.asking.set(id, call.asked)
    let arriving: { stop(why: string): void } | undefined
    const why = () => {
      const { reason } = call.signal
      return reason instanceof Error ? reason.message : 'The visitor has left.'
    }
    const cut = () => {
      const open = one.routes.get(id)
      if (!open) return
      open.cut = true
      body?.stop(why())
      arriving?.stop(why())
      open.unheard = setTimeout(
        () => stop(workspace.key, `The workspace "${workspace.name}" stopped answering.`, true),
        options.renderMs,
      )
      open.unheard.unref?.()
      tell(one, {
        type: 'route-cut',
        id,
        left: call.request.signal.aborted,
        why: why(),
      })
    }
    const answered = new Promise<ChildRouted | ProcessRender>((resolve) => {
      one.routes.set(id, {
        answer: resolve as OpenRoute['answer'],
        cut: false,
        intercepted: call.intercepted,
        over() {
          clearTimeout(this.unheard)
          call.signal.removeEventListener('abort', cut)
          one.routes.delete(id)
          one.serving.delete(id)
          one.lines.delete(id)
          one.asking.delete(id)
          body?.stop('It has been answered.')
        },
      })
    })
    tell(one, {
      type: 'route',
      id,
      ...asked,
      request: {
        ...crossed,
        ...(call.address ? { address: call.address } : {}),
        host: new URL(call.request.url).host,
      },
    })
    if (call.signal.aborted) cut()
    else call.signal.addEventListener('abort', cut, { once: true })
    const answer = await answered
    if (answer.type === 'rendered') return answer
    const { response, id: _id, ...said } = answer
    if (!response) return said
    const received = receivedAnswer(one.bodies, response)
    arriving = received.body
    if (one.routes.get(id)?.cut) arriving?.stop(why())
    return { ...said, response: received.response }
  }

  /**
   * Story 771: one of the workspace's own middleware, in its process, starting it if it is not
   * running; undefined where it answered no `Response`. Neither the start nor what the process
   * loads first is the middleware's time. One that throws, or whose process stops, throws here.
   */
  async function middleware(
    workspace: WorkspaceScope & { name: string },
    asked: Omit<ChildMiddleware, 'type' | 'id' | 'request'>,
    call: ProcessMiddlewareCall,
  ): Promise<Response | undefined> {
    if (paused) throw new PreviewsPausedError()
    const { clock } = call
    const failure = ({ error, paused: resting }: ProcessRender) =>
      resting ? new PreviewsPausedError() : new Error(error ?? 'It stopped.')
    const one = running.get(workspace.key) ?? start(workspace)
    one.usedAt = Date.now()
    const failed = await clock.uncounted(() => up(one))
    if (failed) throw failure(failed)
    const id = next++
    const here = nodeMiddleware(id, one.bodies, call, (message) => tell(one, message))
    const inRequest = AsyncLocalStorage.snapshot()
    one.serving.set(id, call.serving)
    const logs = heard(one, id)
    one.asking.set(id, call.asked)
    const over = AbortSignal.any([clock.signal, call.request.signal, call.sent])
    const cut = () => {
      const open = one.routes.get(id)
      if (!open) return
      const why = over.reason instanceof Error ? over.reason.message : 'The visitor has left.'
      open.cut = true
      here.end(why)
      open.unheard = setTimeout(
        () => stop(workspace.key, `The workspace "${workspace.name}" stopped answering.`, true),
        options.renderMs,
      )
      open.unheard.unref?.()
      tell(one, { type: 'middleware-cut', id, left: call.request.signal.aborted, why })
    }
    let ready!: () => void
    const loaded = new Promise<void>((resolve) => {
      ready = resolve
    })
    const answered = new Promise<Response | undefined>((resolve, reject) => {
      one.routes.set(id, {
        // Taken as it arrives: the next message may end every body of it.
        answer(said) {
          ready()
          if (said.type === 'rendered') return reject(failure(said))
          try {
            resolve(inRequest(() => here.answerOf(workspace.name, said as ChildMiddled)))
          } catch (error) {
            reject(error)
          }
        },
        ready,
        next: (message) => void inRequest(() => here.next(message)),
        cut: false,
        intercepted: call.intercepted,
        over() {
          clearTimeout(this.unheard)
          over.removeEventListener('abort', cut)
          one.routes.delete(id)
          one.serving.delete(id)
          one.lines.delete(id)
          one.asking.delete(id)
          here.end('It has been answered.')
        },
      })
    })
    // It may fail while its process is still waited for.
    answered.catch(() => {})
    tell(one, {
      type: 'middleware',
      id,
      ...asked,
      ...logs,
      request: {
        ...here.crossed,
        ...(call.address ? { address: call.address } : {}),
        host: call.host,
      },
    })
    if (over.aborted) cut()
    else over.addEventListener('abort', cut, { once: true })
    await clock.uncounted(async () => {
      const limit = setTimeout(
        () =>
          stop(
            workspace.key,
            `The workspace "${workspace.name}" took longer than ${Math.round(options.renderMs / 1000)} seconds to load its middleware.`,
            true,
          ),
        options.renderMs,
      )
      await loaded
      clearTimeout(limit)
    })
    return answered
  }

  return {
    render,
    act,
    route,
    middleware,

    /** Stories 769 and 771: its routes and middleware as its files are now, or why it has none. */
    async modulesOf(
      workspace: WorkspaceScope & { name: string },
    ): Promise<PlainModules | { unloaded: string }> {
      const answer = await render(workspace, undefined, NO_PAGE)
      if (answer.paused) throw new PreviewsPausedError()
      return answer.modules ?? { unloaded: answer.error ?? 'It stopped.' }
    },

    /** What they would be with these files changed, by path under `components/`. */
    async tryModules(
      workspace: WorkspaceScope & { name: string },
      changes: ReadonlyMap<string, string | null>,
    ): Promise<Omit<ChildTriedModules, 'type' | 'id' | 'error'>> {
      if (paused) throw new PreviewsPausedError()
      const one = running.get(workspace.key) ?? start(workspace)
      one.usedAt = Date.now()
      const failed = await up(one)
      if (failed) throw new Error(failed.error)
      const id = next++
      const timer = setTimeout(
        () =>
          stop(
            workspace.key,
            `The workspace "${workspace.name}" took longer than ${Math.round(options.renderMs / 1000)} seconds to load its code.`,
            true,
          ),
        options.renderMs,
      )
      const answer = await new Promise<ProcessRender | ChildTriedModules>((resolve) => {
        one.waiting.set(id, resolve as never)
        one.proc.send({ type: 'try-modules', id, changes: [...changes] } satisfies ChildTryModules)
      })
      clearTimeout(timer)
      if (answer.type === 'rendered' || answer.error !== undefined)
        throw new Error(answer.error ?? 'It stopped.')
      return answer
    },

    /** Its views and islands on this node as its files are now (story 755). */
    async bringViews(workspace: WorkspaceScope & { name: string }): Promise<void> {
      await render(workspace, undefined, NO_PAGE)
    },

    /** What the forms of its views say, as its files are now (story 748). */
    async formsOf(workspace: WorkspaceScope & { name: string }): Promise<SiteForms> {
      const answer = await render(workspace, undefined, NO_PAGE)
      if (!answer.siteForms) throw new Error(answer.error ?? 'It stopped.')
      return answer.siteForms
    },

    /**
     * A renderer for the workspace's site that renders its pages in its process:
     * the node resolves the page and settles who may see it, as `Renderer` does,
     * and the process renders it. Everything else is Main's renderer's.
     */
    rendererFor(
      workspace: WorkspaceScope & { name: string },
      shared: Renderer,
      revision: () => string,
    ): Renderer {
      const inProcess = async (
        content: PublishedContent,
        culture: string | null,
        request: RenderRequest,
      ): Promise<DeveloperRenderResult> => {
        const site = request.site as (() => SiteServices) | undefined
        // A call comes back outside the request: made in its context, so on this workspace.
        const inRequest = AsyncLocalStorage.snapshot()
        // Story 726: a page the visit's scratch store holds is drawn from the store's node.
        const scratchNode = scratchNodeOf(content)
        const answer = await render(
          workspace,
          {
            key: content.key,
            ...(scratchNode ? { node: scratchNode, url: content.url } : {}),
            culture,
            draft: request.preview === true,
            request: await plainOf(request, culture),
            revision: revision(),
            site: site !== undefined,
            place: {
              preview: request.preview === true,
              workspace: workspace.name,
              workspaceKey: workspace.key,
            },
          },
          (call) =>
            inRequest(() =>
              answerService(
                {
                  site,
                  ...(options.extensionFields
                    ? { extensionFields: options.extensionFields, staff: request.staff }
                    : {}),
                  shop: options.shop ?? null,
                  culture,
                  url: request.url ?? '/',
                  request: { headers: request.headers ?? new Headers() },
                },
                call,
              ),
            ),
        )
        for (const operation of answer.intercepted ?? []) recordIntercepted(operation)
        const result = resultOf(answer, content, options.stylesheet?.())
        return answer.drawn ? { ...result, drawn: answer.drawn } : result
      }
      return new Proxy(shared, {
        get(target, property) {
          if (property === 'render')
            return async (route: string, host = '', request: RenderRequest = {}) => {
              const found = await target.resolvePage(route, host, request)
              if ('status' in found) return found
              return inProcess(
                found.content,
                found.culture,
                found.product ? { ...request, product: found.product } : request,
              )
            }
          if (property === 'renderModel') return inProcess
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    },

    /** Stops a workspace's process: merged, discarded, or done with. */
    stop: (key: string) => stop(key, 'It was closed.'),

    /** The process id running a workspace's renders, if one is: for tests and the status page. */
    pidOf: (key: string) => running.get(key)?.proc.pid,

    /** The process ids running now, those building islands among them. */
    pids: () => [
      ...[...running.values()].map((one) => one.proc.pid),
      ...[...builders].map((one) => one.pid),
    ],

    /**
     * Stops them all and waits for them to go. While paused none is started: their pages
     * answer `PreviewsPausedError`.
     */
    async pause(off: boolean): Promise<void> {
      paused = off || closed
      if (!off) return
      for (const key of [...running.keys()]) stop(key, PREVIEWS_PAUSED, false, true)
      await gone()
    },

    get size(): number {
      return running.size
    },

    /** Checks the limits now, as the timer does. */
    sweep,

    /** Stops them all as the node stops, starting no more, and waits for them to go. */
    async close(): Promise<void> {
      clearInterval(timer)
      closed = true
      paused = true
      for (const key of [...running.keys()]) stop(key, 'The site is stopping.')
      await gone()
    },
  }
}

export type WorkspaceProcesses = ReturnType<typeof createWorkspaceProcesses>

/** How many failures in the hour put a workspace on the list (story 396). */
export const PROCESS_FAILURES_REPORTED = 3

/** A node not seen within this long runs nothing, as far as the list goes. */
const NODE_SEEN_WITHIN_MS = 60_000

/**
 * The workspaces with a process running on a live node, and those that failed three
 * or more times in the last hour, with who to tell (story 396).
 */
export async function workspaceProcessList(db: Db) {
  const reports = await new WorkspaceProcessRepository(db).report({
    seenWithinMs: NODE_SEEN_WITHIN_MS,
  })
  const workspaces = new WorkspaceRepository(db)
  const out = []
  for (const report of reports) {
    const failing = report.failures >= PROCESS_FAILURES_REPORTED
    if (!failing && report.nodes.length === 0) continue
    const workspace = await workspaces.byKey(report.key)
    const owner = workspace
      ? await db.q
          .selectFrom('user_account')
          .select('user_name')
          .where('key', '=', workspace.ownerKey)
          .executeTakeFirst()
      : undefined
    out.push({
      key: report.key,
      name: workspace?.name ?? null,
      owner: workspace ? { key: workspace.ownerKey, name: owner?.user_name ?? null } : null,
      nodes: report.nodes,
      running: report.nodes.length > 0,
      failing,
      failures: report.failures,
      lastError: report.lastError,
      since: report.since.toISOString(),
    })
  }
  return out
}

async function plainOf(request: RenderRequest, culture: string | null): Promise<PlainRequest> {
  const plain: PlainRequest = {}
  for (const key of [
    'member',
    'origin',
    'url',
    'preview',
    'developer',
    'antiforgery',
    'part',
    'product',
    'order',
    'outcome',
  ] as const)
    if (request[key] !== undefined) (plain as Record<string, unknown>)[key] = request[key]
  if (request.seo)
    plain.seo = typeof request.seo === 'function' ? await request.seo(culture) : request.seo
  if (request.actions?.flash) plain.flash = request.actions.flash
  if (request.actions?.place) plain.place = request.actions.place
  if (request.headers) plain.headers = [...request.headers.entries()]
  return plain
}

function resultOf(
  answer: ProcessRender,
  content: PublishedContent,
  stylesheet: string | undefined,
): RenderResult {
  const caching = {
    personal: answer.personal ?? false,
    ...(answer.revalidate !== undefined ? { revalidate: answer.revalidate } : {}),
    ...(answer.memberFiles ? { memberFiles: answer.memberFiles } : {}),
  }
  switch (answer.status) {
    case 'ok': {
      // Story 452: the process has no stylesheet of its own; the page links the node's.
      const html = answer.html ?? ''
      return {
        status: 'ok',
        html: stylesheet ? withPageStylesheet(html, stylesheet) : html,
        content,
        ...caching,
      }
    }
    case 'outcome':
      return {
        status: 'outcome',
        outcome: Outcome.of((answer.outcome?.status ?? 404) as OutcomeStatus, {
          ...(answer.outcome?.message ? { message: answer.outcome.message } : {}),
          ...(answer.outcome?.location ? { location: answer.outcome.location } : {}),
        }),
        content,
        ...caching,
      }
    case 'redirect':
      return { status: 'redirect', location: answer.location ?? '/', content }
    case 'noTemplate':
      return { status: 'noTemplate', content }
    case 'notFound':
      return { status: 'notFound' }
    default:
      return {
        status: 'error',
        error: answer.paused
          ? new PreviewsPausedError()
          : new Error(answer.error ?? 'It could not be rendered.'),
        content,
      }
  }
}
