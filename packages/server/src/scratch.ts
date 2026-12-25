/**
 * The scratch store (story 726): what an action wrapped in `interceptable` writes through
 * `site()` anywhere but the live site, kept for the tester's visit in a table of its own and
 * never in the live tables. A visit is a signed cookie the first such write sets; its store
 * lasts an hour after its last request, and ends at Exit preview and when its workspace is
 * merged or discarded. docs/actions.md, "Performed only on the live site".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { expireCookie, readCookie, serializeCookie } from '@crombolo/auth'
import {
  clearScratchVisit,
  clearScratchWorkspace,
  type Db,
  type HeldScratch,
  holdsScratch,
  type ScratchPlace,
  sweepScratchRecords,
  touchScratchVisit,
} from '@crombolo/data'
import { hmac, sameSignature } from './preview-tokens.ts'
import { watchedPost } from './watched-post.ts'

/** The cookie naming a tester's visit. */
export const SCRATCH_COOKIE = 'crombolo-scratch'

/** What a job a wrapped action queues is listed as, and the start of the id it is answered. */
export const SCRATCH_JOB_WORDS = 'Queue a job'
export const SCRATCH_JOB_PREFIX = 'scratch-'

/** How often one visit's requests move its hour on: no more than once a minute. */
const TOUCH_EVERY_MS = 60_000

interface VisitScope {
  /** The visit the request's cookie names, its signature checked. */
  visit: string | undefined
  /** The workspace's key the request is served in; empty for Main's preview. */
  workspace: string
  /** Story 734: the back-office person posting, by their user key; none for a link's holder. */
  person: Person
  /** Story 733: the live site, where a rule may intercept but nobody is signed in from a store. */
  live: boolean
  /** A visit this request started, for the cookie its answer sets. */
  started?: string
  /** Story 728: the store an action is tried against, in place of a visit's. */
  held?: HeldScratch
}

type Person = string | null | (() => Promise<string | null>)

const visits = new AsyncLocalStorage<VisitScope>()

/** Runs code that is no part of the visit whose request it may have started in, such as a job. */
export const outsideVisit = <T>(run: () => T): T => visits.exit(run)

/** Tells the post being watched, where one is, of each record as it is kept (story 802). */
const heard = (): Pick<ScratchPlace, 'kept'> => {
  const watched = watchedPost()
  return watched ? { kept: (record) => void watched.made.push(record) } : {}
}

const keyOf = (secret: string) => hmac(secret, 'crombolo/scratch-visit')

/** The cookie's value for a visit: its id and a signature. */
export function signVisit(secret: string, visit: string): string {
  return `${visit}.${hmac(keyOf(secret), visit)}`
}

/** The visit a cookie names; undefined for one that is absent or does not verify. */
export function readVisit(secret: string, value: string | undefined): string | undefined {
  if (!value) return undefined
  const [visit, signature, ...rest] = value.split('.')
  if (!visit || !signature || rest.length > 0 || !/^[0-9a-f-]{36}$/.test(visit)) return undefined
  return sameSignature(hmac(keyOf(secret), visit), signature) ? visit : undefined
}

/** Whether a request carries a visit's cookie at all: what a page render asks before anything else. */
export const carriesVisit = (request: Request): boolean =>
  (request.headers.get('cookie') ?? '').includes(`${SCRATCH_COOKIE}=`)

export interface Scratch {
  /**
   * Runs a post with its visit, and sets the cookie on its answer when it started one; what it
   * keeps is `person`'s, the back-office person posting, by their user key (story 734). `live`
   * is a post to the live site, where only a developer's rule keeps anything.
   */
  within(
    request: Request,
    workspace: string,
    run: () => Promise<Response>,
    person?: Person,
    live?: boolean,
  ): Promise<Response>
  /** Story 756: runs what a visit named by another cookie than this store's asked for. */
  asVisit<T>(at: { visit: string; workspace: string }, run: () => Promise<T>): Promise<T>
  /** Story 728: runs an action being tried against a store held in memory, for no visit. */
  against<T>(held: HeldScratch, run: () => T): T
  /** Where a scratch write goes now; with `start`, a visit is started when there is none. */
  here(start: boolean): ScratchPlace | undefined
  /**
   * Story 733: the visit being answered, off the live site alone, for code wrapped or not;
   * undefined when it has kept nothing, on the live site and in a job.
   */
  visiting(): ScratchPlace | undefined
  /** The visit a request names, its store's hour moved on; undefined when it names none. */
  visitOf(request: Request, workspace: string): Promise<ScratchPlace | undefined>
  /** Ends the visit a request names, at Exit preview: what it held, and the cookie. */
  end(request: Request): Promise<string>
  /** Ends every visit's store in a workspace, merged or discarded. */
  endWorkspace(workspace: string): Promise<number>
  /** Destroys what every visit an hour old held. */
  sweep(now?: number): Promise<number>
}

export function createScratch(options: { db: Db; secret: string; secure: boolean }): Scratch {
  const { db, secret, secure } = options
  const touched = new Map<string, number>()
  const touch = async (visit: string) => {
    const now = Date.now()
    if (now - (touched.get(visit) ?? 0) < TOUCH_EVERY_MS) return
    touched.set(visit, now)
    if (touched.size > 10_000) touched.clear()
    await touchScratchVisit(db, visit, now)
  }
  const named = (request: Request) =>
    carriesVisit(request) ? readVisit(secret, readCookie(request, SCRATCH_COOKIE)) : undefined

  return {
    async within(request, workspace, run, person, live = false) {
      const scope: VisitScope = { visit: named(request), workspace, person: person ?? null, live }
      if (scope.visit) await touch(scope.visit).catch(() => {})
      const response = await visits.run(scope, run)
      if (!scope.started) return response
      const headers = new Headers(response.headers)
      headers.append(
        'set-cookie',
        serializeCookie({ name: SCRATCH_COOKIE, value: signVisit(secret, scope.started), secure }),
      )
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      })
    },

    async asVisit({ visit, workspace }, run) {
      await touch(visit).catch(() => {})
      return visits.run({ visit, workspace, person: null, live: false }, run)
    },

    against: (held, run) =>
      visits.run({ visit: undefined, workspace: '', person: null, live: false, held }, run),

    here(start) {
      const scope = visits.getStore()
      if (!scope) return undefined
      if (scope.held) return { visit: '', workspace: '', held: scope.held }
      const visit = scope.visit ?? scope.started
      const person = scope.person
      if (visit) return { visit, workspace: scope.workspace, person, ...heard() }
      if (!start) return undefined
      scope.started = crypto.randomUUID()
      return { visit: scope.started, workspace: scope.workspace, person, ...heard() }
    },

    visiting() {
      const scope = visits.getStore()
      const visit = scope?.visit ?? scope?.started
      if (!scope || !visit || scope.live || scope.held) return undefined
      return { visit, workspace: scope.workspace, person: scope.person, ...heard() }
    },

    async visitOf(request, workspace) {
      const visit = named(request)
      if (!visit) return undefined
      await touch(visit).catch(() => {})
      return { visit, workspace }
    },

    async end(request) {
      const visit = named(request)
      if (visit && (await holdsScratch(db, visit))) await clearScratchVisit(db, visit)
      if (visit) touched.delete(visit)
      return expireCookie(SCRATCH_COOKIE, secure)
    },

    endWorkspace: (workspace) => clearScratchWorkspace(db, workspace),
    sweep: (now) => sweepScratchRecords(db, now),
  }
}
