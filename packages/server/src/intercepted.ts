/**
 * Story 725: where a request or a job is, for `interceptable`, the line logged for each
 * operation it intercepts, and the card that lists them to whoever posted, carried to the
 * page in a signed cookie that lasts a minute and goes once the page has shown it.
 * docs/actions.md, "Performed only on the live site".
 */
import { expireCookie } from '@crombolo/auth'
import {
  INTERCEPTED_CARD_END,
  INTERCEPTED_CLASS,
  type InterceptedOperation,
  type InterceptPlace,
  interceptedCard,
  interceptedItems,
  isLivePlace,
} from '@crombolo/common'
import {
  askInterceptRule,
  type DecisionFunction,
  type InterceptionScope,
  type InterceptPlaceFacts,
  type InterceptRule,
  interceptionScope,
  interceptRuleOf,
  interceptsAt,
  isInterceptableAction,
  LIVE_RULE_PLACE,
} from '@crombolo/render'
import { readSignedFlash, writeSignedFlash } from './form-submit.ts'
import { logger } from './logging.ts'
import type { ScratchPorts } from './scratch-own.ts'

/** The cookie the list returns to the page in. */
export const INTERCEPTED_COOKIE = 'crombolo-intercepted'

/** The most a card lists; the rest are in the log. */
const MOST = 20

/** `the workspace "Spring"`, `the preview of the workspace "Spring"`, `Main's preview`. Pure. */
export function placeWords(place: InterceptPlace): string {
  if (place.workspace === undefined) return place.preview ? "Main's preview" : 'the live site'
  return place.preview
    ? `the preview of the workspace "${place.workspace}"`
    : `the workspace "${place.workspace}"`
}

const log = logger('intercepted')

/** Story 727: the site's rule for where to intercept, and what a rule is told of a workspace. */
export interface SiteInterception {
  /** `interceptIn` in the site's config; none for the default. */
  readonly rule?: InterceptRule
  /** The key and covering workflows of a place's workspace. */
  facts(place: InterceptPlace): Promise<InterceptPlaceFacts>
  /** Story 733: the visit's scratch store for what `whenIntercepted` keeps, one a scope. */
  readonly scratch?: ScratchPorts
}

/** The site's interception, its facts read by `readFacts` once the workspaces are built. */
export function siteInterception(rule: InterceptRule | undefined): SiteInterception & {
  readFacts(facts: SiteInterception['facts']): void
  keepIn(scratch: ScratchPorts): void
} {
  let scratch: ScratchPorts | undefined
  let read: SiteInterception['facts'] = async () => ({})
  return {
    ...(rule !== undefined ? { rule } : {}),
    facts: (place) => read(place),
    readFacts(facts) {
      read = facts
    },
    get scratch() {
      return scratch
    },
    keepIn(ports) {
      scratch = ports
    },
  }
}

/** The words naming the config's rule in the log and the checks. */
export const SITE_RULE_WORDS = 'in crombolo.config.ts'

/**
 * Runs code at a place: what it wraps is intercepted where its rule says, by default
 * everywhere but the live site. Each one is logged as `from` and what it `does`, never what it
 * `shows`: at info, or as a warning on the live site, where only a developer's rule intercepts.
 */
export function interceptIn<T>(
  place: InterceptPlace,
  from: string,
  run: () => T,
  intercepted: InterceptedOperation[] = [],
  site?: SiteInterception,
): T {
  const live = isLivePlace(place)
  let facts: Promise<InterceptPlaceFacts> | undefined
  const scope: InterceptionScope = {
    place,
    intercepted,
    record: (operation) =>
      live
        ? log.warning(
            'Intercepted "{does}" on the live site, from {from}: a rule for where to intercept answered true there',
            { does: operation.does, from },
          )
        : log.info('Intercepted "{does}" in {place}, from {from}', {
            does: operation.does,
            place: placeWords(place),
            from,
          }),
    ruleFailed: (whose, what) =>
      log.warning('interceptIn {whose} {what}; intercepted in {place} to be safe, from {from}', {
        whose,
        what,
        place: placeWords(place),
        from,
      }),
  }
  if (site) {
    if (site.scratch) scope.scratch = site.scratch()
    scope.facts = () => {
      facts ??= site.facts(place)
      return facts
    }
    const rule = site.rule
    if (rule !== undefined) scope.siteRule = () => interceptsAt(scope, rule, SITE_RULE_WORDS)
  }
  return interceptionScope(scope, run)
}

/** Story 727: what the checks find would intercept on the live site. */
export interface LiveInterceptions {
  /** The config's rule would. */
  config: boolean
  /** The actions, by id, whose rule (their own, else the config's) would. */
  actions: string[]
  /** One line for each, naming it. */
  warnings: string[]
}

/**
 * Asks the config's rule and each wrapped action's what they would answer on the live site,
 * as it would: no preview, workspace, key or workflows. A rule asked once, so one that
 * changes its answer is caught only for the answer it gave.
 */
export function liveInterceptions(
  siteRule: unknown,
  actions?: {
    ids: readonly string[]
    byId(id: string): unknown
    decisions: readonly DecisionFunction[]
  },
): LiveInterceptions {
  const found: LiveInterceptions = { config: false, actions: [], warnings: [] }
  const failure = (failed: string | undefined) => (failed ? ` (it ${failed})` : '')
  const site = siteRule === undefined ? undefined : askInterceptRule(siteRule, LIVE_RULE_PLACE)
  if (site?.intercepts) {
    found.config = true
    found.warnings.push(
      `interceptIn ${SITE_RULE_WORDS} would intercept on the live site${failure(site.failed)}: what it covers would not be performed there.`,
    )
  }
  const all = [
    ...(actions?.ids ?? []).map((id) => [id, actions?.byId(id)] as const),
    ...(actions?.decisions ?? []).map(({ id, run }) => [id, run] as const),
  ]
  for (const [id, action] of all) {
    if (!isInterceptableAction(action)) continue
    const own = interceptRuleOf(action)
    const asked = own !== undefined ? askInterceptRule(own, LIVE_RULE_PLACE) : site
    if (!asked?.intercepts) continue
    found.actions.push(id)
    found.warnings.push(
      own !== undefined
        ? `The action ${id} would be intercepted on the live site by its interceptIn${failure(asked.failed)}.`
        : `The action ${id} would be intercepted on the live site by interceptIn ${SITE_RULE_WORDS}.`,
    )
  }
  return found
}

/** Whether a place intercepts anything. */
export const intercepts = (place: InterceptPlace | undefined): place is InterceptPlace =>
  place !== undefined && !isLivePlace(place)

/** The cookie carrying a post's list to the page it returns to. */
export function interceptedCookie(
  secret: string,
  operations: readonly InterceptedOperation[],
  secure: boolean,
): string {
  const list = operations.slice(0, MOST)
  const value = writeSignedFlash(secret, { list }, [
    { list: list.map(({ does, email }) => ({ does, ...(email ? { email } : {}) })) },
    { list: list.map(({ does }) => ({ does })) },
    { list: list.slice(0, 3).map(({ does }) => ({ does: does.slice(0, 200) })) },
  ])
  return `${INTERCEPTED_COOKIE}=${value}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

const isEmailOrNone = (email: unknown) =>
  email === undefined ||
  (typeof email === 'object' &&
    email !== null &&
    ['id', 'from', 'to', 'subject'].every(
      (part) => typeof (email as Record<string, unknown>)[part] === 'string',
    ))

/** The list a cookie holds, when its signature holds and it is fresh. */
export function readInterceptedCookie(
  secret: string,
  cookie: string | undefined,
): InterceptedOperation[] | undefined {
  const flash = readSignedFlash<{ list?: unknown }>(secret, cookie)
  if (!flash || !Array.isArray(flash.list)) return undefined
  const list = flash.list.filter(
    (op): op is InterceptedOperation =>
      typeof op === 'object' &&
      op !== null &&
      typeof (op as InterceptedOperation).does === 'string' &&
      ((op as InterceptedOperation).shows === undefined ||
        typeof (op as InterceptedOperation).shows === 'string') &&
      isEmailOrNone((op as InterceptedOperation).email),
  )
  return list.length > 0 ? list : undefined
}

/** The cookie's end, once its page has shown the list. */
export const interceptedCookieGone = (secure: boolean): string =>
  expireCookie(INTERCEPTED_COOKIE, secure)

const isHtml = (response: Response) =>
  (response.headers.get('content-type') ?? '').startsWith('text/html')

/** The page with the operations in its card: the one already there, else a new one before `</body>`. Pure. */
export function cardIn(html: string, operations: readonly InterceptedOperation[]): string {
  const opened = html.indexOf(`<dialog open class="${INTERCEPTED_CLASS}"`)
  const closing = opened < 0 ? -1 : html.indexOf(`</ul>${INTERCEPTED_CARD_END}`, opened)
  if (closing >= 0)
    return `${html.slice(0, closing)}${interceptedItems(operations.slice(0, MOST))}${html.slice(closing)}`
  const card = interceptedCard(operations.slice(0, MOST))
  const end = html.lastIndexOf('</body>')
  return end < 0 ? `${html}${card}` : `${html.slice(0, end)}${card}${html.slice(end)}`
}

/** A page with the card in it; anything else as it is. */
export async function withInterceptedCard(
  response: Response,
  operations: readonly InterceptedOperation[],
): Promise<Response> {
  if (operations.length === 0 || !response.body || !isHtml(response)) return response
  const drawn = cardIn(await response.text(), operations)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('etag')
  headers.set('cache-control', 'private, no-store')
  return new Response(drawn, { status: response.status, statusText: response.statusText, headers })
}

/**
 * What a request's answer carries of what it intercepted: a redirect, the cookie for the page
 * it goes to; a page, the card. Anything else, such as JSON, only the log.
 */
export async function answerIntercepted(
  response: Response,
  operations: readonly InterceptedOperation[],
  cookie: (operations: readonly InterceptedOperation[]) => string,
): Promise<Response> {
  if (operations.length === 0) return response
  if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
    const headers = new Headers(response.headers)
    headers.append('set-cookie', cookie(operations))
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }
  return withInterceptedCard(response, operations)
}
