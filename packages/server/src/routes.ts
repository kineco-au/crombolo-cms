/**
 * Route handlers (story 211): a site's own endpoints and a server bundle's, at
 * the paths they declare. One pipeline for both: the method, the rate limit,
 * the member check, CSRF, the handler under a time limit, and its answer made a
 * response — a `Result`'s value as JSON, an outcome as its status, an error as
 * problem+json or the status page. docs/rendering.md, "Route handlers".
 */

import { type CorsPolicy, isPreflight, preflightResponse, withCors } from '@crombolo/api-delivery'
import {
  type CookieOptions,
  type FieldError,
  type InterceptPlace,
  isOutcome,
  LIVE_PLACE,
  Ok,
  type Outcome,
  type RouteMethod,
  type RouteOptions,
  refuseAfterAnswer,
  type SiteRoute,
} from '@crombolo/common'
import { ANTIFORGERY_HEADER, type PageOutcome, requestScope } from '@crombolo/render'
import { askingAfter, heldAnswer, requestReference, streamedAnswer } from './after.ts'
import { type LetGo, sendsOfRoute } from './held-sends.ts'
import { answerIntercepted, interceptIn, type SiteInterception } from './intercepted.ts'
import { isSitePath, requestCookies } from './middleware.ts'
import { RateLimiter } from './rate-limit.ts'
import { compareRoutePaths, mostExactFirst, routePath } from './route-paths.ts'
import { outsideVisit } from './scratch.ts'
import { SITE_BACKOFFICE_OWNER } from './site-backoffice.ts'
import { withSiteWrites } from './site-content.ts'

/** A member as a route sees them: their key, for limits, and their group names. */
export interface RouteMember {
  key: string
  roles: readonly string[]
}

export interface RouteDeps<Member extends RouteMember> {
  backOfficePath: string
  /** The handler's time limit; 0 for none. */
  timeoutMs: number
  /** The site-wide limit per caller a minute; 0 for none. */
  defaultPerMinute: number
  /** The site's services for a caller, the member looked up when asked. */
  siteFor(member: () => Promise<Member | undefined>): () => unknown
  /** The member signed in by cookie, and how to check their anti-forgery token. */
  session(
    request: Request,
  ): Promise<{ member: Member; verify(token: string | null): Promise<boolean> } | undefined>
  /** The member a bearer token names. */
  memberByToken?(token: string): Promise<Member | undefined>
  callerAddress(request: Request): string
  /** 206's status page for a request that prefers HTML. */
  statusPage(request: Request, outcome: PageOutcome): Promise<Response>
  logError(message: string, properties: Record<string, unknown>): void
  showDetails: boolean
  /** The origins a route with `cors: true` answers. */
  cors?: CorsPolicy
  now?: () => number
  /** The routes kept with the serving components (story 767), the same list until they change. */
  current?(): readonly DeclaredRoute[]
  /** Story 725: where a request to one of the site's own routes was made. */
  placeOf?(request: Request): Promise<InterceptPlace>
  /** Story 725: the cookie carrying what a request intercepted to the page it redirects to. */
  interceptedCookie?(operations: readonly { does: string; shows?: string }[]): string
  /** Story 727: the site's rule for where to intercept, and its workspaces' facts. */
  interception?: SiteInterception
  /** Story 746: sends what one of the site's own routes asked to, once it has answered. */
  letGo?: LetGo
}

/** A route with what it needs added to its context, such as a bundle's capabilities. */
/** How a route is answered: with the site's checks, and anything its context adds. */
export interface RouteInvokeOptions {
  checks: boolean
  extra?: Record<string, unknown>
  /** `site()` for the handler in place of the member's: a staff screen's, as the user (story 431). */
  site?: () => unknown
  /** Story 725: where it was posted from, as an action's signed field says. */
  place?: InterceptPlace
  /** Story 769: a workspace's own counts of its callers, apart from the live site's. */
  counts?: Map<string, RateLimiter>
  /** Story 769: the answer to a request whose handler took too long, in place of a 504. */
  late?: () => Promise<Response>
  /** Story 769: the answer to a handler that failed with an error the caller is to be told of. */
  failed?: (error: unknown) => Promise<Response> | undefined
}

const NOTHING_SENT: LetGo = async () => {}

/** Who the site's own routes are declared by; a bundle's say its id. */
export const SITE_ROUTE_OWNER = 'the site'

export interface DeclaredRoute {
  route: SiteRoute
  /** Who declared it, for errors and logs: the site, or a bundle by id. */
  owner: string
  /** The file it is kept in and the name it is exported by, for one under `components/routes/`. */
  file?: string
  name?: string
  extra?: (caller: { member?: RouteMember; via: 'cookie' | 'token' }) => Record<string, unknown>
}

const BEARER = /^Bearer\s+(\S+)$/i
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const MINUTE = 60_000

/** Every reason a set of site routes cannot be mounted: reserved paths, and two routes that clash. */
export function siteRouteProblems(
  routes: readonly DeclaredRoute[],
  backOfficePath: string,
): string[] {
  const problems: string[] = []
  const seen = new Map<string, DeclaredRoute>()
  const read: Array<{ entry: DeclaredRoute; path: ReturnType<typeof routePath> }> = []
  for (const entry of routes) {
    const { route } = entry
    const said = entry.file ?? entry.owner
    if (!route.path.startsWith('/') || route.path.startsWith('//'))
      problems.push(`${said}: the route "${route.path}" must be a path starting with /.`)
    else if (!isSitePath(route.path.replace(/[:*(].*$/, ''), backOfficePath))
      problems.push(
        `${said}: the route "${route.path}" is under one of crombolo's own paths (/umbraco, /crombolo, /media or the back office).`,
      )
    try {
      new URLPattern({ pathname: route.path })
    } catch {
      problems.push(`${said}: "${route.path}" is not a path pattern.`)
      continue
    }
    const key = routeKey(route.path)
    const other = seen.get(key)
    if (other) {
      problems.push(
        entry.file && entry.file === other.file
          ? `${entry.file}: "${other.name}" and "${entry.name}" both claim the route "${route.path}".`
          : `${said} and ${other.file ?? other.owner} both claim the route "${route.path}".`,
      )
      continue
    }
    seen.set(key, entry)
    const path = routePath(route.path)
    // Two that a config or extensions list keep the order they are listed in.
    for (const one of read) {
      if (!entry.file && !one.entry.file) continue
      const stand = compareRoutePaths(one.path, path)
      if (stand === 'same')
        problems.push(
          `${said} and ${one.entry.file ?? one.entry.owner} both claim the route "${route.path}".`,
        )
      else if (stand === 'neither')
        problems.push(
          `${said}: "${route.path}" and "${one.path.path}" (${one.entry.file ?? one.entry.owner}) can match the same address, and neither is more exact. Change one of the paths.`,
        )
    }
    read.push({ entry, path })
  }
  return problems
}

/** What a path is, whatever its parameters are called. */
const routeKey = (path: string) => path.toLowerCase().replace(/:[\p{L}_$][\p{L}\p{N}_$]*/gu, ':')

/** Which of these routes answers a path, the most exact first, and its params. */
export function routeMatcher(entries: readonly DeclaredRoute[]) {
  const compiled = mostExactFirst(entries).map((entry) => ({
    ...entry,
    pattern: new URLPattern({ pathname: entry.route.path }),
  }))
  return (pathname: string) => {
    for (const entry of compiled) {
      const found = entry.pattern.exec({ pathname })
      if (found)
        return {
          entry,
          params: Object.fromEntries(
            Object.entries(found.pathname.groups).filter(
              (pair): pair is [string, string] =>
                typeof pair[1] === 'string' && !/^\d+$/.test(pair[0]),
            ),
          ),
        }
    }
    return undefined
  }
}

/** The methods a route answers, `HEAD` and `OPTIONS` included. */
function allowed(route: SiteRoute): string {
  const methods = new Set(Object.keys(route.handlers))
  if (methods.has('GET')) methods.add('HEAD')
  methods.add('OPTIONS')
  return [...methods].join(', ')
}

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  410: 'Gone',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

const prefersHtml = (request: Request) => {
  const accept = request.headers.get('accept') ?? ''
  const html = accept.indexOf('text/html')
  const json = accept.search(/application\/(problem\+)?json/)
  return html >= 0 && (json < 0 || html < json)
}

/** Why a route's signal is aborted once its answer has been sent. */
const ANSWERED = new Error('The answer has been sent.')

/** Builds the site's route pipeline over its routes and its bundles'. */
export function createRoutes<Member extends RouteMember>(
  declared: readonly DeclaredRoute[],
  deps: RouteDeps<Member>,
) {
  let listed = [...declared]
  const NONE: readonly DeclaredRoute[] = []
  let table:
    | {
        kept: readonly DeclaredRoute[]
        listed: readonly DeclaredRoute[]
        all: DeclaredRoute[]
        match: ReturnType<typeof routeMatcher>
      }
    | undefined
  /** The routes now: those kept with the components, and the listed ones; replaced in one step. */
  const now = () => {
    const kept = deps.current?.() ?? NONE
    if (table?.kept !== kept || table.listed !== listed) {
      const all = [...kept, ...listed]
      table = { kept, listed, all, match: routeMatcher(all) }
    }
    return table
  }
  const defaultLimiter =
    deps.defaultPerMinute > 0
      ? new RateLimiter({ max: deps.defaultPerMinute, windowMs: MINUTE, now: deps.now })
      : undefined
  // By its path, not the route itself: a caller's count carries over a change to its code.
  const ownLimiters = new Map<string, RateLimiter>()
  const limiterFor = (
    { route, owner }: DeclaredRoute,
    counts?: Map<string, RateLimiter>,
  ): RateLimiter | undefined => {
    const limit = route.options.rateLimit
    if (limit === false) return undefined
    if (!limit) {
      if (!counts || !defaultLimiter) return defaultLimiter
      const shared =
        counts.get('') ??
        new RateLimiter({ max: deps.defaultPerMinute, windowMs: MINUTE, now: deps.now })
      counts.set('', shared)
      return shared
    }
    const limiters = counts ?? ownLimiters
    const key = `${owner}\n${route.options.audience ?? 'site'}\n${routeKey(route.path)}`
    let own = limiters.get(key)
    if (!own) {
      own = new RateLimiter({ max: limit.perMinute, windowMs: MINUTE, now: deps.now })
      limiters.set(key, own)
    } else own.limitTo(limit.perMinute)
    return own
  }

  /** A refusal or failure, as problem+json, or as the status page for a browser. */
  const problem = async (
    request: Request,
    status: number,
    details: {
      message?: string
      errors?: readonly FieldError[]
      reference?: string
      headers?: Record<string, string>
    } = {},
  ): Promise<Response> => {
    const headers = { 'cache-control': 'private, no-store', ...details.headers }
    if (prefersHtml(request) && status !== 405 && status !== 429) {
      const page = await deps.statusPage(request, {
        status,
        name: status === 500 ? 'serverError' : (TITLES[status] ?? 'error'),
        message: details.message,
        errors: details.errors ?? [],
        ...(details.reference ? { reference: details.reference } : {}),
      })
      const out = new Headers(page.headers)
      for (const [name, value] of Object.entries(headers)) out.set(name, value)
      return new Response(page.body, { status, headers: out })
    }
    return Response.json(
      {
        type: 'about:blank',
        title: TITLES[status] ?? 'Error',
        status,
        ...(details.message ? { detail: details.message } : {}),
        ...(details.errors?.length ? { errors: details.errors } : {}),
        ...(details.reference ? { reference: details.reference } : {}),
      },
      { status, headers: { 'content-type': 'application/problem+json', ...headers } },
    )
  }

  const fromOutcome = (request: Request, outcome: Outcome) =>
    outcome.isRedirect
      ? new Response(null, {
          status: outcome.status,
          headers: { location: outcome.location as string, 'cache-control': 'no-store' },
        })
      : problem(request, outcome.status, { message: outcome.message, errors: outcome.errors })

  /** Whether an unsafe, cookie-authenticated request came from a page of this site. */
  const fromThisSite = async (
    request: Request,
    url: URL,
    verify: (token: string | null) => Promise<boolean>,
  ): Promise<boolean> => {
    const site = request.headers.get('sec-fetch-site')
    if (site === 'same-origin') return true
    const origin = request.headers.get('origin')
    if (!site && origin && origin === url.origin) return true
    if (await verify(request.headers.get(ANTIFORGERY_HEADER))) return true
    const type = request.headers.get('content-type') ?? ''
    if (/application\/x-www-form-urlencoded|multipart\/form-data/.test(type)) {
      const form = await request
        .clone()
        .formData()
        .catch(() => undefined)
      const token = form?.get('__antiforgery')
      if (typeof token === 'string' && (await verify(token))) return true
    }
    return false
  }

  /**
   * Answers a request with one route: everything but matching, which
   * `handle` does for site routes and a bundle does for its back-office ones.
   */
  async function invoke(
    entry: DeclaredRoute,
    request: Request,
    url: URL,
    params: Record<string, string>,
    options: RouteInvokeOptions = { checks: true },
  ): Promise<Response> {
    const policy = entry.route.options.cors ? deps.cors : undefined
    if (!policy) return answer(entry, request, url, params, options)
    if (isPreflight(request)) return preflightResponse(policy, request, allowed(entry.route))
    return withCors(policy, request, await answer(entry, request, url, params, options))
  }

  /**
   * Story 733: a route of a bundle's or a staff screen is the live site's wherever it is asked
   * from, so nobody a visit's scratch store holds is signed in to it.
   */
  const answer = (...asked: Parameters<typeof answerHere>): Promise<Response> => {
    const { owner } = asked[0]
    return owner === SITE_ROUTE_OWNER || owner.startsWith('the action ')
      ? askingAfter(() => answerHere(...asked))
      : outsideVisit(() => askingAfter(() => answerHere(...asked)))
  }

  async function answerHere(
    entry: DeclaredRoute,
    request: Request,
    url: URL,
    params: Record<string, string>,
    options: RouteInvokeOptions,
  ): Promise<Response> {
    const { route } = entry
    const method = request.method.toUpperCase() as RouteMethod
    let handler = route.handlers[method]
    if (!handler && method === 'HEAD') handler = route.handlers.GET
    if (!handler && method === 'OPTIONS')
      return new Response(null, { status: 204, headers: { allow: allowed(route) } })
    if (!handler)
      return problem(request, 405, {
        message: `${url.pathname} answers ${allowed(route)}.`,
        headers: { allow: allowed(route) },
      })

    // Who is calling: a bearer token, or the member's session cookie, looked up once.
    const bearer = BEARER.exec(request.headers.get('authorization') ?? '')?.[1]
    let identified:
      | Promise<{ member: Member | undefined; verify?: (token: string | null) => Promise<boolean> }>
      | undefined
    const identify = () => {
      identified ??= bearer
        ? (deps.memberByToken?.(bearer) ?? Promise.resolve(undefined)).then((member) => ({
            member,
          }))
        : deps
            .session(request)
            .then((session) => ({ member: session?.member, verify: session?.verify }))
      return identified
    }
    const member = async () => (await identify()).member

    if (options.checks) {
      const limiter = limiterFor(entry, options.counts)
      if (limiter) {
        const signedIn = await member()
        const limit = route.options.rateLimit
        const by = limit ? limit.by : undefined
        const key =
          signedIn && by !== 'caller'
            ? `member:${signedIn.key.toLowerCase()}`
            : `caller:${deps.callerAddress(request)}`
        const wait = limiter.take(key)
        if (wait)
          return problem(request, 429, {
            message: 'Too many requests. Try again in a moment.',
            headers: { 'retry-after': String(wait) },
          })
      }
      const required = route.options.members
      if (required) {
        const signedIn = await member()
        if (!signedIn) return problem(request, 401, { message: 'Sign in to continue.' })
        if (
          typeof required === 'object' &&
          !required.groups.some((group) =>
            signedIn.roles.some((role) => role.toLowerCase() === group.toLowerCase()),
          )
        )
          return problem(request, 403, { message: 'Your account does not have access to this.' })
      }
      if (route.options.csrf !== false && UNSAFE.has(method) && !bearer) {
        const { member: cookieMember, verify } = await identify()
        if (cookieMember && verify && !(await fromThisSite(request, url, verify)))
          return problem(request, 403, {
            message:
              'This request was refused because it did not come from a page of this site. Send it with crombolo.fetch from /crombolo/bundle.js, or include the anti-forgery token.',
          })
      }
    }

    const cookies: string[] = []
    const deadline = new AbortController()
    const signal = AbortSignal.any([request.signal, deadline.signal])
    const site = options.site ?? deps.siteFor(member)
    const context = {
      params,
      url,
      cookies: requestCookies(request),
      setCookie: (name: string, value: string, cookie: CookieOptions = {}) => {
        refuseAfterAnswer('setCookie()')
        const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${cookie.path ?? '/'}`]
        if (cookie.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(cookie.maxAge)}`)
        if (cookie.expires) parts.push(`Expires=${cookie.expires.toUTCString()}`)
        if (cookie.domain) parts.push(`Domain=${cookie.domain}`)
        if (cookie.secure ?? true) parts.push('Secure')
        if (cookie.httpOnly ?? true) parts.push('HttpOnly')
        parts.push(`SameSite=${cookie.sameSite ?? 'Lax'}`)
        cookies.push(parts.join('; '))
      },
      site,
      member,
      signal,
      ...(entry.extra?.({ member: await member(), via: bearer ? 'token' : 'cookie' }) ?? {}),
      ...options.extra,
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const overran = new Promise<'overran'>((resolve) => {
      if (deps.timeoutMs > 0)
        timer = setTimeout(() => {
          deadline.abort(new Error(`${url.pathname} took longer than ${deps.timeoutMs}ms.`))
          resolve('overran')
        }, deps.timeoutMs)
    })
    // Story 725: an action's place is its field's; a site route's, where it was asked.
    const place =
      options.place ??
      (entry.owner === SITE_ROUTE_OWNER ? await deps.placeOf?.(request) : undefined) ??
      LIVE_PLACE
    const from = entry.owner.startsWith('the action ')
      ? entry.owner
      : `the route ${method} ${route.path}`
    const intercepted: { does: string; shows?: string }[] = []
    let response: Response
    try {
      const work = Promise.resolve().then(() =>
        interceptIn(
          place,
          from,
          () =>
            requestScope(
              { headers: request.headers, address: deps.callerAddress(request), host: url.host },
              site,
              () =>
                // The site's own routes may change content (story 298), named for the audit.
                entry.owner === SITE_ROUTE_OWNER || entry.owner === SITE_BACKOFFICE_OWNER
                  ? withSiteWrites(
                      {
                        via: `${entry.owner === SITE_ROUTE_OWNER ? 'route' : 'back-office route'} ${method} ${route.path}`,
                        source: 'request',
                      },
                      () =>
                        sendsOfRoute(deps.letGo ?? NOTHING_SENT, request, signal, () =>
                          handler(request, context as never),
                        ),
                    )
                  : handler(request, context as never),
            ),
          intercepted,
          deps.interception,
        ),
      )
      work.catch(() => {})
      const answer = await Promise.race([work, overran])
      if (answer === 'overran')
        response = await (options.late?.() ??
          problem(request, 504, { message: 'This took too long to answer.' }))
      else if (answer instanceof Response) {
        response = answer
        heldAnswer(answer)
        streamedAnswer()
      } else if (isOutcome(answer)) response = await fromOutcome(request, answer)
      else if (answer instanceof Ok) response = Response.json(answer.value)
      else
        throw new Error(
          `${entry.owner}'s ${method} ${route.path} answered with neither a Response nor a Result.`,
        )
    } catch (error) {
      const told = isOutcome(error) ? undefined : options.failed?.(error)
      if (isOutcome(error)) response = await fromOutcome(request, error)
      else if (told) response = await told
      else {
        const reference = requestReference()
        const message = error instanceof Error ? error.message : String(error)
        deps.logError(
          'The route {method} {path} ({owner}) failed, reference {reference}: {error}',
          {
            method,
            path: url.pathname,
            owner: entry.owner,
            reference,
            error: error instanceof Error ? (error.stack ?? message) : message,
          },
        )
        response = await problem(request, 500, {
          reference,
          ...(deps.showDetails ? { message } : {}),
        })
      }
    } finally {
      clearTimeout(timer)
    }
    if (deps.interceptedCookie)
      response = await answerIntercepted(response, intercepted, deps.interceptedCookie)

    const headers = new Headers(response.headers)
    for (const cookie of cookies) headers.append('set-cookie', cookie)
    // Kept only where the handler said so, and only for a read.
    if (!headers.has('cache-control') || (method !== 'GET' && method !== 'HEAD'))
      headers.set('cache-control', 'private, no-store')
    const body = method === 'HEAD' ? null : response.body
    // Story 224: the signal ends once the answer has been sent, its body read
    // to the end, failed or cancelled, so nothing still listening is kept alive.
    const answered = () => deadline.abort(ANSWERED)
    if (!body) answered()
    const sent = body?.pipeThrough(
      new TransformStream({ flush: answered, cancel: answered } as Transformer<
        Uint8Array,
        Uint8Array
      >),
    )
    return new Response(sent ?? null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /** The route a site path matches, with its params. */
  const match = (pathname: string) => now().match(pathname)

  return {
    get routes(): readonly DeclaredRoute[] {
      return now().all
    },
    match,
    invoke,
    /** A refusal or failure, as problem+json, or as the status page for a browser. */
    problem,
    /**
     * Adds routes while the server runs (story 346), checked against those
     * already there; answers why they cannot be, and adds none then.
     */
    add(entries: readonly DeclaredRoute[]): string[] {
      const problems = siteRouteProblems([...now().all, ...entries], deps.backOfficePath)
      if (problems.length > 0) return problems
      listed = [...listed, ...entries]
      return []
    },
    /** Takes out every route one owner declared. */
    remove(owner: string): void {
      listed = listed.filter((entry) => entry.owner !== owner)
    },
    /** A site request a route answers, or undefined for content finding to have it. */
    async handle(request: Request, url: URL): Promise<Response | undefined> {
      const found = match(url.pathname)
      if (!found) return undefined
      return invoke(found.entry, request, url, found.params)
    },
  }
}

export type SiteRoutes = ReturnType<typeof createRoutes>
export type { RouteOptions }
