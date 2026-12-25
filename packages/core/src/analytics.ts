/**
 * What an analytics tool answers (story 602): the script a published page loads, and the figures
 * the back office shows beside a page and in Insights. A site names its tools as
 * `analytics.tools` in `crombolo.config.ts`; the IDs each needs are given in Settings, and its
 * secret, if it has one, only in the environment.
 * docs/analytics.md.
 */

/** One thing a tool's setup asks for. */
export interface AnalyticsField {
  /** Its name in a setup and on the command line: `site`. */
  id: string
  /** What Settings calls it: "Site". */
  label: string
  /** A setup without it is still a setup. */
  optional?: boolean
  placeholder?: string
}

/** The secret a tool reads figures with, given in the environment and never in Settings. */
export interface AnalyticsSecret {
  /** What Settings calls it: "API key". */
  label: string
  /** The variable it is read from: `PLAUSIBLE_API_KEY`. */
  variable: string
  /** Whether it was given. */
  set: boolean
}

/** A setup's values by field. Never a secret. */
export type AnalyticsSetup = Readonly<Record<string, string>>

/** What a page loads: one script, with the attributes it is given. */
export interface AnalyticsScript {
  src: string
  attributes?: Readonly<Record<string, string>>
  /**
   * How Crombolo counts pages itself (story 626): `src` loads with the tool's own page counting
   * off, and these run in the page as JavaScript. Without it the tool counts pages on its own.
   */
  pages?: {
    /** Runs once before the tool's script is added, such as a queue for calls made before it loads. */
    before?: string
    /** Counts the page the browser shows now. */
    count: string
  }
}

/** What every call to the tool is given. */
export interface AnalyticsCall {
  /** Fires when the caller gives up, or when Crombolo's bound runs out. */
  signal: AbortSignal
  /** How the tool is reached: refuses the server's own network unless the site allows it. */
  fetch: typeof fetch
}

/** Days, `YYYY-MM-DD`, both included. */
export interface AnalyticsPeriod {
  from: string
  to: string
}

/** One address a page is visited at; `host` unset where the site has no domain for it. */
export interface AnalyticsAddress {
  host?: string
  path: string
}

export interface AnalyticsPageQuery {
  addresses: readonly AnalyticsAddress[]
  period: AnalyticsPeriod
  /** The period compared with, as long as `period` and just before it. */
  before: AnalyticsPeriod
}

export interface AnalyticsShare {
  name: string
  visitors: number
}

/** A page's figures. What a tool has no answer for is left out. */
export interface AnalyticsPageFigures {
  views: number
  visitors: number
  before: { views: number; visitors: number }
  /** Views on each day of the period, every day listed. */
  days?: Array<{ day: string; views: number }>
  /** Where visitors came from, most first. */
  sources?: AnalyticsShare[]
  /** Their devices, most first. */
  devices?: AnalyticsShare[]
  /** Something to know about these figures, said to a person, such as small numbers left out. */
  note?: string
}

export interface AnalyticsTopQuery {
  /** Only visits to these hosts; every host the setup counts when empty. */
  hosts: readonly string[]
  period: AnalyticsPeriod
  before: AnalyticsPeriod
  take: number
}

/** One address in a list of the most viewed. */
export interface AnalyticsTopAddress extends AnalyticsAddress {
  views: number
  visitors: number
  /** Views in the period before. */
  viewsBefore: number
}

export interface AnalyticsProvider {
  /** Its name in the config and on the command line: `plausible`. */
  readonly id: string
  /** What Settings calls it: "Plausible". */
  readonly name: string
  readonly fields: readonly AnalyticsField[]
  /** The secret it reads figures with, where it needs one. */
  readonly secret?: AnalyticsSecret
  /** How long a call may take; ten seconds when unset. */
  readonly timeoutMs?: number
  /**
   * What it still needs before it works, said to a person, such as "Figures need an API key";
   * undefined when nothing. Settings marks its card with it, and it stands where figures would.
   */
  missing?(): string | undefined
  /** What is wrong with a setup, or undefined. */
  problem(setup: AnalyticsSetup): string | undefined
  /** The script a page loads for this setup. */
  script(setup: AnalyticsSetup): AnalyticsScript
  /** The addresses a site's content security policy has to allow. */
  origins(setup: AnalyticsSetup): string[]
  /** Whether figures can be asked for: a tool may count without its secret. */
  reads(setup: AnalyticsSetup): boolean
  page(
    setup: AnalyticsSetup,
    query: AnalyticsPageQuery,
    call: AnalyticsCall,
  ): Promise<AnalyticsPageFigures>
  top(
    setup: AnalyticsSetup,
    query: AnalyticsTopQuery,
    call: AnalyticsCall,
  ): Promise<AnalyticsTopAddress[]>
  /** Resolves when the tool answers to this setup; an `AnalyticsError` says why not. */
  check(setup: AnalyticsSetup, call: AnalyticsCall): Promise<void>
}

/**
 * Why a call failed: the key refused, the site unknown to the tool, too many requests, the tool
 * not answering, or anything else.
 */
export type AnalyticsFailure = 'key' | 'site' | 'busy' | 'down' | 'failed'

export class AnalyticsError extends Error {
  constructor(
    readonly tool: string,
    readonly failure: AnalyticsFailure,
    message: string,
    options: { cause?: unknown } = {},
  ) {
    super(message, options)
    this.name = 'AnalyticsError'
  }
}

export const ANALYTICS_TIMEOUT_MS = 10_000

const CALLS = ['problem', 'script', 'origins', 'reads', 'page', 'top', 'check'] as const
const OPTIONAL = ['missing'] as const
const BOUND = ['page', 'top', 'check'] as const

/** What is wrong with something named as an analytics tool: an empty list when nothing is. */
export function analyticsProviderProblems(provider: unknown): string[] {
  if (typeof provider !== 'object' || provider === null) return ['it is not an object']
  const p = provider as Record<string, unknown>
  const problems: string[] = []
  if (typeof p.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(p.id))
    problems.push('its id is not a lowercase word')
  if (typeof p.name !== 'string' || p.name.trim() === '') problems.push('it has no name')
  if (!Array.isArray(p.fields) || p.fields.length === 0) problems.push('it has no fields')
  else
    for (const field of p.fields as unknown[]) {
      const f = field as Partial<AnalyticsField> | null
      if (!f || typeof f.id !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(f.id))
        problems.push('a field has no id')
      else if (typeof f.label !== 'string' || f.label.trim() === '')
        problems.push(`its field ${f.id} has no label`)
    }
  for (const call of CALLS) if (typeof p[call] !== 'function') problems.push(`it has no ${call}()`)
  if (p.missing !== undefined && typeof p.missing !== 'function')
    problems.push('its missing is not a function')
  if (p.secret !== undefined) {
    const secret = p.secret as Partial<AnalyticsSecret> | null
    if (!secret || typeof secret.variable !== 'string' || typeof secret.label !== 'string')
      problems.push('its secret has no label or variable')
  }
  if (p.timeoutMs !== undefined && !(typeof p.timeoutMs === 'number' && p.timeoutMs > 0))
    problems.push('its timeoutMs is not a number of milliseconds')
  return problems
}

/**
 * The tool with its calls to the outside bounded: each settles by its time, whether or not the
 * tool honours the signal, and anything it throws is an `AnalyticsError`.
 */
export function boundedAnalytics(provider: AnalyticsProvider): AnalyticsProvider {
  const ms = provider.timeoutMs ?? ANALYTICS_TIMEOUT_MS
  const bound =
    (name: (typeof BOUND)[number]) =>
    (...args: unknown[]): Promise<unknown> => {
      const call = args.at(-1) as AnalyticsCall
      const signal = AbortSignal.any([AbortSignal.timeout(ms), call.signal])
      const fail = (failure: AnalyticsFailure, message: string, cause?: unknown) =>
        new AnalyticsError(provider.name, failure, message, { cause })
      const stopped = () =>
        call.signal.aborted
          ? fail('failed', `${provider.name} was not waited for.`, call.signal.reason)
          : fail('down', `${provider.name} did not answer within ${Math.round(ms / 1000)} seconds.`)
      if (signal.aborted) return Promise.reject(stopped())
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(stopped())
        signal.addEventListener('abort', onAbort, { once: true })
        const method = provider[name] as (...a: unknown[]) => Promise<unknown>
        Promise.resolve()
          .then(() => method.apply(provider, [...args.slice(0, -1), { ...call, signal }]))
          .then(
            (value) => (signal.aborted ? reject(stopped()) : resolve(value)),
            (error: unknown) => {
              if (signal.aborted) return reject(stopped())
              reject(
                error instanceof AnalyticsError
                  ? error
                  : fail('failed', error instanceof Error ? error.message : String(error), error),
              )
            },
          )
          .finally(() => signal.removeEventListener('abort', onAbort))
      })
    }
  const wrapped: Record<string, unknown> = {
    id: provider.id,
    name: provider.name,
    fields: provider.fields,
    timeoutMs: ms,
    ...(provider.secret ? { secret: provider.secret } : {}),
  }
  for (const name of OPTIONAL)
    if (typeof provider[name] === 'function') wrapped[name] = provider[name].bind(provider)
  for (const name of CALLS)
    wrapped[name] = (BOUND as readonly string[]).includes(name)
      ? bound(name as (typeof BOUND)[number])
      : (provider[name] as (...a: unknown[]) => unknown).bind(provider)
  return wrapped as unknown as AnalyticsProvider
}

/** The days a period of `days` covers, ending yesterday in UTC, and the same before it. */
export function analyticsPeriods(
  days: number,
  now = new Date(),
): { period: AnalyticsPeriod; before: AnalyticsPeriod } {
  const DAY = 86_400_000
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const day = (at: number) => new Date(at).toISOString().slice(0, 10)
  const to = today - DAY
  const from = to - (days - 1) * DAY
  return {
    period: { from: day(from), to: day(to) },
    before: { from: day(from - days * DAY), to: day(from - DAY) },
  }
}

/** Every day from `from` to `to`, in order. Pure. */
export function analyticsDays({ from, to }: AnalyticsPeriod): string[] {
  const out: string[] = []
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000)
    out.push(new Date(at).toISOString().slice(0, 10))
  return out
}
