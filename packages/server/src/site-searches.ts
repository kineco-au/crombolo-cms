/**
 * What visitors search for (story 603): counted in memory as a visitor's search is answered,
 * written every few seconds, listed in Insights and set up in Settings → Search.
 * docs/search.md, "What visitors search for".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import {
  type AuditEntryInput,
  addSearchPhrases,
  type CountedPhrase,
  type Db,
  PHRASES_A_DAY,
  readKeyValue,
  removeSearchPhrases,
  type SearchPhrase,
  searchedFor,
  searchPhrase,
  writeKeyValue,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'
import type { SettingSource } from './seo.ts'

/** What a site offers its searches to another, or the command line, under. */
export const SITE_SEARCHES = 'site-searches'

export const SITE_SEARCHES_KEY = 'Crombolo.SiteSearches.Settings'

const log = logger('SiteSearches')

export interface SiteSearchesSettings {
  countSearches: boolean
  /** Months a day's counts are kept; 0 keeps them all. */
  keepSearchesMonths: number
}

export interface SiteSearchesState {
  effective: SiteSearchesSettings
  sources: Record<keyof SiteSearchesSettings, SettingSource>
}

type Overrides = { [K in keyof SiteSearchesSettings]?: SiteSearchesSettings[K] | null }

const DEFAULTS: SiteSearchesSettings = { countSearches: true, keepSearchesMonths: 12 }

const MOST_MONTHS = 1200

/** The changes a body asks for, or why it is refused. Pure. */
export function parseSiteSearchesSettings(body: unknown): Overrides | string {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return 'Expected an object of settings.'
  const { countSearches: on, keepSearchesMonths: months } = body as Record<string, unknown>
  if (on !== undefined && on !== null && typeof on !== 'boolean')
    return 'Counting searches is on or off.'
  if (
    months !== undefined &&
    months !== null &&
    (!Number.isInteger(months) || Number(months) < 0 || Number(months) > MOST_MONTHS)
  )
    return `The months to keep searches are a whole number, up to ${MOST_MONTHS}.`
  return {
    ...(on === undefined ? {} : { countSearches: on as boolean | null }),
    ...(months === undefined ? {} : { keepSearchesMonths: months as number | null }),
  }
}

async function saved(db: Db): Promise<Overrides> {
  const raw = await readKeyValue(db, SITE_SEARCHES_KEY)
  if (!raw) return {}
  try {
    const parsed = parseSiteSearchesSettings(JSON.parse(raw))
    return typeof parsed === 'string' ? {} : parsed
  } catch {
    return {}
  }
}

/** The settings in force: each a saved value, else the configuration's, else the default. */
export async function readSiteSearchesSettings(
  db: Db,
  config: Pick<CromboloConfig, 'siteSearch'>,
): Promise<SiteSearchesState> {
  const own = await saved(db)
  const from = <K extends keyof SiteSearchesSettings>(
    name: K,
  ): [SiteSearchesSettings[K], SettingSource] => {
    const here = own[name]
    if (here !== undefined && here !== null) return [here as SiteSearchesSettings[K], 'backoffice']
    const configured = config.siteSearch?.[name]
    return configured === undefined
      ? [DEFAULTS[name], 'default']
      : [configured as SiteSearchesSettings[K], 'config']
  }
  const [countSearches, counting] = from('countSearches')
  const [keepSearchesMonths, keeping] = from('keepSearchesMonths')
  return {
    effective: { countSearches, keepSearchesMonths },
    sources: { countSearches: counting, keepSearchesMonths: keeping },
  }
}

/** Saves changes, a `null` going back to the configuration; answers why when refused. */
export async function saveSiteSearchesSettings(
  db: Db,
  changes: unknown,
): Promise<string | undefined> {
  const parsed = parseSiteSearchesSettings(changes)
  if (typeof parsed === 'string') return parsed
  const merged = Object.fromEntries(
    Object.entries({ ...(await saved(db)), ...parsed }).filter(([, value]) => value !== null),
  )
  await writeKeyValue(db, SITE_SEARCHES_KEY, JSON.stringify(merged))
  return undefined
}

export const dayOf = (at: Date): string => at.toISOString().slice(0, 10)

/** The first day still kept, or undefined when every day is. Pure. */
export function searchesKeptSince(months: number, now = new Date()): string | undefined {
  if (months <= 0) return undefined
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 0))
  // The same day of the month that long ago, or that month's last.
  const day = Math.min(now.getUTCDate(), first.getUTCDate())
  return dayOf(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day)))
}

/** Removes what is past the months it is kept for, and returns how many searches. */
export async function removeOldSearches(
  db: Db,
  config: Pick<CromboloConfig, 'siteSearch'>,
  now = new Date(),
): Promise<number> {
  const { effective } = await readSiteSearchesSettings(db, config)
  const since = searchesKeptSince(effective.keepSearchesMonths, now)
  return since ? removeSearchPhrases(db, since) : 0
}

/** A language as it is grouped by, however it was spelt. */
function cultureOf(culture: string | null | undefined): string {
  try {
    return culture ? (Intl.getCanonicalLocales(culture)[0] ?? '') : ''
  } catch {
    return ''
  }
}

interface Search extends SearchPhrase {
  culture: string
  at: number
  results: number
  filtered: boolean
}

/** How long a phrase waits for a longer one typed after it. */
const TYPING_MS = 3_000
/** The most phrases waiting at once; past it the oldest wait no longer. */
const MOST_WAITING = 1_000

export interface Searched {
  query: string
  culture: string | null | undefined
  /** When it was asked, as answers can come back in another order. */
  at: number
  results: number
  /** Whether it was narrowed by type, tag or date. */
  filtered: boolean
}

/** The searches one page render makes: the same words twice are one. */
export type OneRender = Map<string, Search>

export class SearchCounter {
  #db: Db
  #config: Pick<CromboloConfig, 'siteSearch'>
  #waiting: Search[] = []
  #counted = new Map<string, CountedPhrase>()
  #rest = new Map<string, number>()
  #writing: Promise<void> = Promise.resolve()
  #timer: ReturnType<typeof setInterval>

  constructor(db: Db, config: Pick<CromboloConfig, 'siteSearch'>, everyMs = 10_000) {
    this.#db = db
    this.#config = config
    this.#timer = setInterval(() => void this.write(), everyMs)
    this.#timer.unref()
  }

  /** Notes a visitor's answered search. Never throws, and waits for nothing. */
  saw(search: Searched, render: OneRender = new Map()): void {
    const phrase = searchPhrase(search.query)
    if (!phrase) return
    const culture = cultureOf(search.culture)
    const same = render.get(`${culture}\n${phrase.folded}`)
    if (same) {
      same.results = Math.max(same.results, search.results)
      same.filtered &&= search.filtered
      return
    }
    const seen: Search = {
      ...phrase,
      culture,
      at: search.at,
      results: search.results,
      filtered: search.filtered,
    }
    render.set(`${culture}\n${phrase.folded}`, seen)
    const typing = (shorter: Search, longer: Search) =>
      shorter.culture === longer.culture &&
      longer.folded.length > shorter.folded.length &&
      longer.folded.startsWith(shorter.folded) &&
      longer.at >= shorter.at &&
      longer.at - shorter.at <= TYPING_MS
    if (this.#waiting.some((other) => typing(seen, other))) return
    // The longest alone: each letter typed took the one before it away already.
    let last = -1
    for (const [i, other] of this.#waiting.entries())
      if (typing(other, seen) && other.folded.length > (this.#waiting[last]?.folded.length ?? 0))
        last = i
    if (last >= 0) this.#waiting.splice(last, 1)
    this.#waiting.push(seen)
    if (this.#waiting.length > MOST_WAITING)
      for (const old of this.#waiting.splice(0, MOST_WAITING / 2)) this.#count(old)
  }

  #count(search: Search): void {
    const day = dayOf(new Date(search.at))
    const key = `${day}\n${search.culture}\n${search.folded}`
    const nothing = search.results === 0 ? 1 : 0
    const nothingFiltered = search.filtered ? nothing : 0
    const held = this.#counted.get(key)
    if (held) {
      held.typed = search.typed
      held.searched += 1
      held.results = search.results
      held.nothing += nothing
      held.nothingFiltered += nothingFiltered
    } else if (this.#counted.size >= PHRASES_A_DAY)
      this.#rest.set(day, (this.#rest.get(day) ?? 0) + 1)
    else
      this.#counted.set(key, {
        day,
        culture: search.culture,
        typed: search.typed,
        folded: search.folded,
        searched: 1,
        results: search.results,
        nothing,
        nothingFiltered,
      })
  }

  /** Writes what has been counted, and with `all` what still waits for a longer phrase too. */
  write(all = false): Promise<void> {
    this.#writing = this.#writing.then(() => this.#write(all))
    return this.#writing
  }

  async #write(all: boolean): Promise<void> {
    const settled = Date.now() - TYPING_MS
    const waiting = this.#waiting
    this.#waiting = all ? [] : waiting.filter((search) => search.at > settled)
    for (const search of waiting) if (all || search.at <= settled) this.#count(search)
    if (this.#counted.size === 0 && this.#rest.size === 0) return
    const phrases = [...this.#counted.values()]
    const rest = this.#rest
    this.#counted = new Map()
    this.#rest = new Map()
    try {
      const { effective } = await readSiteSearchesSettings(this.#db, this.#config)
      if (effective.countSearches) await addSearchPhrases(this.#db, phrases, rest)
    } catch (error) {
      // The error can quote what was searched for, so only its kind is logged.
      log.warning('{n} phrases visitors searched for could not be counted: {kind}', {
        n: phrases.length,
        kind: String((error as { code?: unknown })?.code ?? (error as Error)?.name ?? 'error'),
      })
    }
  }

  /** Forgets what is in memory, as the searches kept are cleared. */
  async forget(): Promise<void> {
    await this.#writing
    this.#waiting = []
    this.#counted.clear()
    this.#rest.clear()
  }

  async close(): Promise<void> {
    clearInterval(this.#timer)
    await this.write(true)
  }
}

const DAY_MS = 86_400_000
const MOST_LISTED = 500

const isDay = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && dayOf(new Date(`${text}T00:00:00Z`)) === text

const refused = (detail: string) =>
  Response.json(
    { title: detail, code: 'bad-query', status: 400, detail },
    { status: 400, headers: NO_STORE },
  )
const forbidden = (title: string) =>
  Response.json({ title, code: 'forbidden', status: 403 }, { status: 403, headers: NO_STORE })

const NO_STORE = { 'cache-control': 'no-store' }

export interface SiteSearchesHost {
  /**
   * Answers below `site-searches`, for the back office and the remote protocol alike: `''`
   * lists with GET and clears with DELETE, `settings` reads with GET and saves with PUT.
   */
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

export function createSiteSearches(options: {
  db: Db
  config: Pick<CromboloConfig, 'siteSearch'>
  counter: SearchCounter
  /** Where a request came from, for the audit log. */
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
}): SiteSearchesHost {
  const { db, config, counter, clientAddress } = options
  const audit = (request: Request, principal: Principal, action: string, detail: string) =>
    recordAudit(db, {
      category: 'settings',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'SiteSearches',
      entityName: null,
      detail,
      ...clientAddress(request),
    })

  async function list(url: URL): Promise<Response> {
    const ask = url.searchParams
    const today = dayOf(new Date())
    const to = ask.get('to') || today
    if (!isDay(to)) return refused(`"${to}" must be a date, such as 2026-10-01`)
    const from = ask.get('from') || dayOf(new Date(Date.parse(to) - 29 * DAY_MS))
    if (!isDay(from)) return refused(`"${from}" must be a date, such as 2026-10-01`)
    const skip = Number(ask.get('skip') ?? 0)
    const take = Number(ask.get('take') ?? 50)
    if (
      !Number.isInteger(skip) ||
      skip < 0 ||
      !Number.isInteger(take) ||
      take < 1 ||
      take > MOST_LISTED
    )
      return refused(`skip and take are whole numbers, take 1–${MOST_LISTED}`)
    await counter.write()
    const culture = ask.get('culture')
    const { effective } = await readSiteSearchesSettings(db, config)
    const found = await searchedFor(db, {
      from,
      to,
      ...(culture ? { culture: cultureOf(culture) || culture } : {}),
      nothing: ask.get('nothingFound') === 'true',
      text: ask.get('text') ?? '',
      skip,
      take,
    })
    return Response.json(
      { from, to, counting: effective.countSearches, ...found },
      { headers: NO_STORE },
    )
  }

  return {
    async handle(request, rest, principal) {
      const { method } = request
      if (rest === '' && method === 'GET')
        return hasSection(principal, 'insights')
          ? list(new URL(request.url))
          : forbidden('You may not see what visitors search for here')
      if (rest !== '' && rest !== 'settings')
        return Response.json({ title: 'Nothing here', status: 404 }, { status: 404 })
      if (!hasSection(principal, 'settings'))
        return forbidden('You may not change how searches are counted here')
      if (rest === '' && method === 'DELETE') {
        await counter.forget()
        const searches = await removeSearchPhrases(db)
        await audit(request, principal, 'Clear', `${searches} searches`)
        return Response.json({ searches }, { headers: NO_STORE })
      }
      if (rest === 'settings' && method === 'PUT') {
        const body = await request.json().catch(() => undefined)
        const problem = await saveSiteSearchesSettings(db, body)
        if (problem) return refused(problem)
        await audit(request, principal, 'Save', JSON.stringify(body))
      } else if (rest !== 'settings' || method !== 'GET')
        return new Response('Method Not Allowed', { status: 405 })
      return Response.json(await readSiteSearchesSettings(db, config), { headers: NO_STORE })
    },
  }
}
