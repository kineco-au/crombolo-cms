/**
 * Story 545: the live site, as this site reaches it. One client, built once and shared by
 * members, form entries and the back office's switcher, so whatever any of them last heard
 * is what the switcher shows. Nothing here calls the live site by itself: only `check`, and
 * the calls members and form entries make, do. docs/configuration.md, "The live site".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import type { AreaName } from '@crombolo/core'
import { type CromboloConfig, type LiveSite, namedLiveSite } from './config.ts'
import { safeScreenHref } from './extension-screens.ts'
import { entryAccess } from './form-entries-api.ts'
import {
  createMembersClient,
  type LiveSiteOutcome,
  type LiveSiteState,
  type MembersClient,
} from './members-remote.ts'

export interface LiveSiteReach {
  readonly site: LiveSite
  readonly client: MembersClient
  /** What the last call to it learned; `unknown` before any. */
  outcome(): LiveSiteOutcome
  /** One status call under the time limit; checks made while one runs share it. */
  check(): Promise<LiveSiteOutcome>
}

/** The live site's one client, when `liveSite` is set; undefined otherwise. */
export function liveSiteFor(
  config: Pick<CromboloConfig, 'liveSite'>,
  options: { fetch?: typeof fetch; now?: () => number } = {},
): LiveSiteReach | undefined {
  const site = namedLiveSite(config)
  if (!site) return undefined
  const client = createMembersClient({
    source: site.address,
    client: site.client,
    timeoutMs: site.timeoutMs,
    fetch: options.fetch,
    now: options.now,
  })
  let checking: Promise<LiveSiteOutcome> | undefined
  return {
    site,
    client,
    outcome: () => client.outcome(),
    check() {
      checking ??= client.status().finally(() => {
        checking = undefined
      })
      return checking
    },
  }
}

/**
 * Whether someone may open a section on the live side, and so have it checked: Members,
 * Content or Media (whose live sections share their grants, story 546), Custom tables (story 549),
 * Approvals with Form entries (story 547), or an extension's section declared `live` or `both` that they hold. Pure.
 */
export function mayOpenLiveSide(
  principal: Principal,
  sections: readonly { alias: string; side?: string }[],
): boolean {
  return (
    hasSection(principal, 'members') ||
    hasSection(principal, 'site') ||
    hasSection(principal, 'media') ||
    hasSection(principal, 'tables') ||
    entryAccess(principal).read ||
    sections.some(
      (section) =>
        (section.side === 'live' || section.side === 'both') &&
        hasSection(principal, section.alias as AreaName),
    )
  )
}

/** A link an extension offers: a label, and a place the back office may follow. */
export interface LiveSiteLink {
  label: string
  href: string
}

/** Why an extension says the live site isn't answering, and what to offer beside Try again. */
export interface LiveSiteStateAnswer {
  reason: string
  action?: LiveSiteLink
}

/** What the extensions and the site's own code answered, the first of each in install order. */
export interface LiveSiteAnswers {
  state?: LiveSiteStateAnswer
  between?: LiveSiteLink
  /** Story 830: that this site needs attention, shown beside its name. */
  attention?: LiveSiteLink
}

/** What `<plugin>/api/live-site` answers. */
export interface LiveSiteStatus {
  names: { here: string; live: string }
  state: LiveSiteState
  reason?: string
  action?: LiveSiteLink
  between?: LiveSiteLink
  /** Story 830: that this site needs attention, and where to see to it. */
  attention?: LiveSiteLink
  checkedAt?: string
  /** Story 547: entries waiting there for this site's account, as last learned. */
  toReview?: number
}

/** How long an extension's `state`, `between` or `attention` may take before it counts as no answer. */
export const LIVE_SITE_HANDLER_MS = 2000

const LIMIT = { label: 60, reason: 300 }
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CONTROL = /[\u0000-\u001f\u007f]/g

const words = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined
  const said = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()
  return said ? said.slice(0, max) : undefined
}

/** A label and link an extension answered, cleaned as a screen's links are; undefined when unusable. Pure. */
export function liveSiteLink(raw: unknown): LiveSiteLink | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { label, href } = raw as { label?: unknown; href?: unknown }
  const shown = words(label, LIMIT.label)
  const safe = safeScreenHref(href)
  return shown && safe ? { label: shown, href: safe } : undefined
}

/** An extension's `state` answer, cleaned; undefined when it gives no reason. Pure. */
export function liveSiteStateAnswer(raw: unknown): LiveSiteStateAnswer | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { reason, action } = raw as { reason?: unknown; action?: unknown }
  const said = words(reason, LIMIT.reason)
  if (!said) return undefined
  const offered = liveSiteLink(action)
  return { reason: said, ...(offered ? { action: offered } : {}) }
}

/**
 * Runs one handler under `LIVE_SITE_HANDLER_MS`: an error, a refusal or a late answer is no
 * answer. The handler is given a signal that aborts when the time is up.
 */
export async function askInTime<T>(
  ask: (signal: AbortSignal) => unknown,
  clean: (raw: unknown) => T | undefined,
  ms = LIVE_SITE_HANDLER_MS,
): Promise<T | undefined> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(undefined)
    }, ms)
  })
  try {
    const answer = await Promise.race([
      Promise.resolve()
        .then(() => ask(controller.signal))
        .catch(() => undefined),
      late,
    ])
    return clean(answer)
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/** Handlers that speak of the live site: an extension's, or the site's own. */
export interface LiveSiteHandlers<C> {
  state?: (context: C) => unknown
  between?: (context: C) => unknown
  attention?: (context: C) => unknown
}

/** The handlers a `liveSite` may have. */
export const LIVE_SITE_HANDLERS = ['state', 'between', 'attention'] as const
export type LiveSiteHandlerName = (typeof LIVE_SITE_HANDLERS)[number]

/**
 * What one set of handlers says, all asked at once, each under its time limit, each given
 * the context `contextOf` makes with its signal. A failure is reported, and is no answer.
 */
export async function liveSiteAnswersOf<C>(
  handlers: LiveSiteHandlers<C>,
  contextOf: (signal: AbortSignal) => C,
  failed?: (name: LiveSiteHandlerName, error: unknown) => void,
): Promise<LiveSiteAnswers> {
  const ask = (name: LiveSiteHandlerName) => (signal: AbortSignal) => {
    const handler = handlers[name]
    if (typeof handler !== 'function') return undefined
    return Promise.resolve()
      .then(() => handler(contextOf(signal)))
      .catch((error: unknown) => {
        failed?.(name, error)
        return undefined
      })
  }
  const [state, between, attention] = await Promise.all([
    askInTime(ask('state'), liveSiteStateAnswer),
    askInTime(ask('between'), liveSiteLink),
    askInTime(ask('attention'), liveSiteLink),
  ])
  return present({ state, between, attention })
}

const present = (answers: LiveSiteAnswers): LiveSiteAnswers =>
  Object.fromEntries(Object.entries(answers).filter(([, value]) => value)) as LiveSiteAnswers

/** The first answer of each kind, in the order the answers are given. Pure. */
export function firstAnswers(answers: readonly LiveSiteAnswers[]): LiveSiteAnswers {
  const first = <K extends keyof LiveSiteAnswers>(name: K) =>
    answers.find((answer) => answer[name])?.[name]
  return present({
    state: first('state'),
    between: first('between'),
    attention: first('attention'),
  })
}

/**
 * The status the back office is given: an extension's reason when one is given, else what
 * the last real call learned. Pure.
 */
export function liveSiteStatus(
  names: LiveSiteStatus['names'],
  outcome: LiveSiteOutcome,
  answers: LiveSiteAnswers,
  now = Date.now(),
): LiveSiteStatus {
  const links = {
    ...(answers.between ? { between: answers.between } : {}),
    ...(answers.attention ? { attention: answers.attention } : {}),
  }
  if (answers.state)
    return {
      names,
      state: 'not-answering',
      reason: answers.state.reason,
      ...(answers.state.action ? { action: answers.state.action } : {}),
      ...links,
      checkedAt: new Date(now).toISOString(),
    }
  return {
    names,
    state: outcome.state,
    ...(outcome.state === 'refused' && outcome.reason ? { reason: outcome.reason } : {}),
    ...(outcome.state === 'answering' && outcome.toReview !== undefined
      ? { toReview: outcome.toReview }
      : {}),
    ...links,
    ...(outcome.at !== undefined ? { checkedAt: new Date(outcome.at).toISOString() } : {}),
  }
}
