/**
 * `after()` in a workspace's own process (story 772). The process keeps the code, and the node
 * that answers the request keeps its place in line: told of each as it is asked for, it says when
 * the answer has gone and one is to run, answers what it asks of the site's services as the
 * request's, and times, counts and logs it as any other. docs/workspaces.md, "A process of its own".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { type InterceptedOperation, isOutcome } from '@crombolo/common'
import {
  type AfterRun,
  afterScope,
  currentAfterPort,
  linesHere,
  onceAnswered,
  recordIntercepted,
  unlistedInterception,
} from '@crombolo/render'
import type { ServiceAnswer, ServiceCall } from './workspace-services.ts'

/** Node to process: run what was kept as `task`, its calls and its answer going by `id`. */
export interface ChildAfter {
  type: 'after'
  id: number
  task: number
}

/** Node to process: one running is out of time, or one kept will never be run. */
export type ChildAfterOver =
  | { type: 'after-cut'; id: number }
  | { type: 'after-drop'; task: number }

/** Process to node: the request or the `after()` running as `id` asked for `task`. */
export interface ChildAfterAsked {
  type: 'after-asked'
  id: number
  task: number
}

/** Process to node: how the one run as `id` ended. */
export interface ChildAfterRan {
  type: 'after-ran'
  id: number
  error?: string
  intercepted?: InterceptedOperation[]
}

// ------------------------------------------------------------------ in the process

const askingAs = new AsyncLocalStorage<number>()

/** What the node knows the code running now by: its request's id, or that of an `after()` of it. */
export const askedAs = (id: number): number => askingAs.getStore() ?? id

/** The process's side: what its requests' code gave `after()`. */
export function createChildAfters(
  send: (message: ChildAfterAsked | ChildAfterRan) => void,
  /** Runs code whose lines are sent, where they are asked for (story 803). */
  logged: <T>(call: { id: number; logs?: true }, run: () => Promise<T>) => Promise<T>,
) {
  const kept = new Map<number, { run: AfterRun; here: <T>(run: () => T) => T; logs?: true }>()
  const running = new Map<number, AbortController>()
  let next = 1

  /** Runs an action, a route or a middleware the node asked for as `id`. */
  const within = async <T>(
    id: number,
    run: () => Promise<T>,
    /** Gives what it asks for what it lacks itself, such as `site()` in a middleware. */
    asker: <R>(work: () => R) => R = (work) => work(),
  ): Promise<T> => {
    let over = false
    const port = {
      ask(given: AfterRun) {
        if (over)
          throw new Error('after() was called once the work it belongs to had ended: `await` it.')
        const task = next++
        const here = AsyncLocalStorage.snapshot()
        kept.set(task, {
          run: given,
          here: (work) => here(() => asker(work)),
          ...(linesHere() ? { logs: true } : {}),
        })
        send({ type: 'after-asked', id, task })
      },
    }
    try {
      return await afterScope(port, run)
    } finally {
      over = true
    }
  }

  return {
    within,

    async run({ id, task }: ChildAfter): Promise<void> {
      const one = kept.get(task)
      kept.delete(task)
      if (!one) return send({ type: 'after-ran', id, error: 'It is no longer here to run.' })
      const stop = new AbortController()
      running.set(id, stop)
      const intercepted: InterceptedOperation[] = []
      let error: string | undefined
      try {
        await one.here(() =>
          logged({ id, ...(one.logs ? { logs: true } : {}) }, () =>
            within(id, () =>
              askingAs.run(id, () =>
                unlistedInterception(
                  () => onceAnswered(async () => void (await one.run({ signal: stop.signal }))),
                  intercepted,
                ),
              ),
            ),
          ),
        )
      } catch (thrown) {
        error = isOutcome(thrown)
          ? `it threw an answer of ${thrown.status}, and the visitor has had theirs`
          : thrown instanceof Error
            ? (thrown.stack ?? thrown.message)
            : String(thrown)
      }
      running.delete(id)
      send({
        type: 'after-ran',
        id,
        ...(error !== undefined ? { error } : {}),
        ...(intercepted.length > 0 ? { intercepted } : {}),
      })
    },

    over(message: ChildAfterOver): void {
      if (message.type === 'after-drop') kept.delete(message.task)
      else running.get(message.id)?.abort(new Error('It ran out of time, and was cut off.'))
    },
  }
}

// ------------------------------------------------------------------ on the node

/** Runs one the process keeps, in the context it is called in; `processes` gives it. */
export type RunChildAfter = (
  task: number,
  signal: AbortSignal,
  serving: (call: ServiceCall) => Promise<ServiceAnswer>,
  asked: ChildAfterAsker,
) => Promise<ChildAfterRan>

/** Told of each `after()` the process's code calls; `drop` forgets one there. */
export type ChildAfterAsker = (
  task: number,
  ran: RunChildAfter,
  drop: (task: number) => void,
) => void

/**
 * What a request handed to a process does with its `after()`s: called in the context of the
 * handler on the node, each goes to the request's own line, `serve` making its calls.
 */
export function childAfters(serve: (call: ServiceCall) => Promise<ServiceAnswer>): ChildAfterAsker {
  const inRequest = AsyncLocalStorage.snapshot()
  return (task, ran, drop) =>
    inRequest(() => {
      const port = currentAfterPort()
      if (!port) return drop(task)
      port.ask(
        async ({ signal }) => {
          const inAfter = AsyncLocalStorage.snapshot()
          const { error, intercepted = [] } = await ran(
            task,
            signal,
            (call) => inAfter(() => serve(call)),
            childAfters(serve),
          )
          for (const operation of intercepted) recordIntercepted(operation)
          if (error !== undefined) throw new Error(error)
        },
        () => drop(task),
      )
    })
}
