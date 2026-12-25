/**
 * Analytics (story 602): the tools a site connects in Settings, the one that counts visits for
 * every website but those left out, its script added to every published page, and its figures
 * beside each page and in Insights. A tool's key comes only from the environment. The same
 * answers serve the back office and the remote protocol. docs/analytics.md.
 */
import { createHash } from 'node:crypto'
import type { Principal } from '@crombolo/api-management/domain'
import { canReadDocumentAt, hasSection, type NodeLookup } from '@crombolo/api-management/domain'
import {
  type AnalyticsAddress,
  AnalyticsError,
  type AnalyticsFailure,
  type AnalyticsPageFigures,
  type AnalyticsProvider,
  type AnalyticsSetup,
  type AnalyticsTopAddress,
  analyticsPeriods,
  boundedAnalytics,
  normaliseUuid,
} from '@crombolo/core'
import {
  type AuditEntryInput,
  type Db,
  keepFigures,
  keptFigures,
  now,
  type RedirectRepository,
} from '@crombolo/data'
import type { CacheSnapshot, PublishedCache, PublishedContent } from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import type { AnalyticsConfig } from './config.ts'
import { logger } from './logging.ts'
import { OutboundRefused, pinnedFetch } from './outbound-address.ts'

/** What a site offers its analytics to another, or the command line, under. */
export const ANALYTICS = 'analytics'
/** Where a page's script is served from: `/crombolo/analytics/<hash>.js`. */
export const ANALYTICS_SCRIPT_PATH = '/crombolo/analytics'

/** A tool's IDs, by tool: `Crombolo.Analytics.Connection.plausible`. */
const CONNECTION_KEY = 'Crombolo.Analytics.Connection'
/** The tool that counts, and the websites left out. */
const COUNTING_KEY = 'Crombolo.Analytics.Counting'
/** How long an answer is used before the tool is asked again. */
export const FIGURES_FRESH_MS = 15 * 60_000
/** How long a server leaves a tool alone after it says it has had too many requests. */
const BUSY_MS = 60_000
/** How stale another server's copy of the setup may be before it reads it again. */
export const SETUPS_TTL_MS = 30_000
export const ANALYTICS_DAYS = [7, 30, 90] as const
const TOP_SHOWN = 25
const MOST_SHOWN = 100

const log = logger('Analytics')

type Env = Record<string, string | undefined>

export interface AnalyticsFailureView {
  failure: AnalyticsFailure
  message: string
}

/** A tool's IDs as kept, and why the tool last refused them, if it did. Never a secret. */
interface StoredConnection {
  values: Record<string, string>
  refused?: AnalyticsFailureView
}

interface StoredCounting {
  tool?: string
  /** The websites left out, by top-level page key. */
  off: string[]
}

/** A tool and the IDs it is connected with. */
export interface ActiveSetup {
  tool: AnalyticsProvider
  values: AnalyticsSetup
}

interface Connection extends ActiveSetup {
  refused?: AnalyticsFailureView
}

/** A top-level page with a domain of its own. */
export interface Website {
  key: string
  name: string
  hosts: string[]
}

/** The refusals that say the connection itself is wrong, which Settings marks. */
const REFUSALS: readonly AnalyticsFailure[] = ['key', 'site']

/** What a tool lacks to read figures, in its own words. */
const needsOf = (tool: AnalyticsProvider) => tool.missing?.() ?? null

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const valuesOf = (tool: AnalyticsProvider, values: AnalyticsSetup) =>
  Object.fromEntries(
    tool.fields.filter((f) => text(values[f.id])).map((f) => [f.id, text(values[f.id])]),
  )
const parsed = <T>(value: string | null | undefined): T | undefined => {
  try {
    return value ? (JSON.parse(value) as T) : undefined
  } catch {
    return undefined
  }
}

async function readStored(db: Db) {
  const rows = await db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where((eb) => eb.or([eb('key', '=', COUNTING_KEY), eb('key', 'like', `${CONNECTION_KEY}.%`)]))
    .execute()
  const connections = new Map<string, StoredConnection>()
  let counting: StoredCounting = { off: [] }
  for (const row of rows) {
    if (row.key === COUNTING_KEY) {
      const found = parsed<Partial<StoredCounting>>(row.value)
      counting = {
        ...(typeof found?.tool === 'string' ? { tool: found.tool } : {}),
        off: Array.isArray(found?.off) ? found.off.filter((k) => typeof k === 'string') : [],
      }
    } else {
      const found = parsed<StoredConnection>(row.value)
      if (found?.values) connections.set(row.key.slice(CONNECTION_KEY.length + 1), found)
    }
  }
  return { connections, counting }
}

async function writeKey(db: Db, key: string, value: unknown) {
  await db.q.deleteFrom('key_value').where('key', '=', key).execute()
  if (value !== undefined)
    await db.q
      .insertInto('key_value')
      .values({ key, value: JSON.stringify(value), update_date: now(db) })
      .execute()
}

/** Whether a tool counts visits, read from the config and the database alone. */
export async function analyticsInUse(db: Db, config: AnalyticsConfig): Promise<boolean> {
  if (config.tools.length === 0) return false
  const { connections, counting } = await readStored(db)
  const tool = config.tools.find((t) => t.id === counting.tool)
  const connection = tool ? connections.get(tool.id) : undefined
  return Boolean(tool && connection && !tool.problem(valuesOf(tool, connection.values)))
}

/**
 * The loader a page loads: it adds the tool's script at once, or once the banner allows it, and
 * counts that page; `page()` counts each page a front end moves to without loading one (story
 * 626). Pure.
 */
export function loaderScript(setup: ActiveSetup, consent: 'banner' | 'always'): string {
  const { src, attributes = {}, pages } = setup.tool.script(setup.values)
  const set = Object.entries(attributes)
    .map(([name, value]) => `s.setAttribute(${JSON.stringify(name)},${JSON.stringify(value)});`)
    .join('')
  const count = pages ? `if(!on)return;${pages.count}` : ''
  return `/* ${setup.tool.name}, ${consent === 'always' ? 'at once' : 'once the visitor agrees'} (Crombolo) */
(function(){var c=window.crombolo=window.crombolo||{},on=false;function page(){${count}}function load(){if(on)return;on=true;${pages?.before ?? ''}var s=document.createElement('script');s.defer=true;s.src=${JSON.stringify(src)};${set}document.head.appendChild(s);page()}c.analytics={allow:load,refuse:function(){},page:page};${consent === 'always' ? 'load();' : ''}})();
`
}

interface Setups {
  /** Each tool in the config with IDs kept, by its id. */
  connections: Map<string, Connection>
  /** The tool that counts, where it is connected. */
  counting?: ActiveSetup
  /** The websites left out, by top-level page key. */
  off: Set<string>
  /** The loader's address and body, while a tool counts. */
  script?: { path: string; body: string }
  readAt: number
}

/** A setup's identity, for the answers kept for it: never a secret. */
const identityOf = (setup: ActiveSetup) =>
  JSON.stringify([
    setup.tool.id,
    valuesOf(setup.tool, setup.values),
    setup.tool.origins(setup.values),
  ])

const hashOf = (value: string) => createHash('sha256').update(value).digest('hex')

/** A page's address, from its URL: `//host/path` or `/path`. Pure. */
export function addressOf(url: string): AnalyticsAddress | undefined {
  if (!url || url === '#') return undefined
  if (url.startsWith('//')) {
    const rest = url.slice(2)
    const slash = rest.indexOf('/')
    const host = (slash < 0 ? rest : rest.slice(0, slash)).toLowerCase()
    return { host, path: slash < 0 ? '/' : rest.slice(slash) || '/' }
  }
  if (/^https?:\/\//.test(url)) {
    const parsed = new URL(url)
    return { host: parsed.hostname.toLowerCase(), path: parsed.pathname }
  }
  return { path: url }
}

/** The websites of a published site: its top-level pages with a domain of their own. Pure. */
export function websitesIn(snapshot: CacheSnapshot): Website[] {
  const view =
    snapshot.views.get((snapshot.defaultCulture ?? '').toLowerCase()) ??
    [...snapshot.views.values()][0]
  if (!view) return []
  const out: Website[] = []
  for (const root of view.roots) {
    const hosts = [
      ...new Set(
        snapshot.domains
          .filter((d) => d.nodeId === root.id && !d.isWildcard && !d.domainName.startsWith('/'))
          .map((d) => (d.domainName.split('/')[0] ?? '').toLowerCase())
          .filter(Boolean),
      ),
    ]
    if (hosts.length > 0) out.push({ key: root.key.toLowerCase(), name: root.name, hosts })
  }
  return out
}

/** The key of the top-level page a page is under, itself if it is one. */
function rootOf(snapshot: CacheSnapshot, key: string): string | undefined {
  for (const view of snapshot.views.values()) {
    let content = view.byKey.get(key.toLowerCase())
    if (!content) continue
    let id = view.parentIdOf.get(content.id)
    while (id !== undefined && view.byId.has(id)) {
      content = view.byId.get(id) as PublishedContent
      id = view.parentIdOf.get(id)
    }
    return content.key.toLowerCase()
  }
  return undefined
}

export interface PageAddress extends AnalyticsAddress {
  culture: string | null
  /** For an earlier address: the day it stopped being the page's. */
  until?: string
}

/** What a question asked of the tool came to: its answer, when, and why it may be old. */
interface Answered<T> {
  answer?: T
  askedAt?: string
  problem?: AnalyticsFailureView
}

const NO_STORE = { 'cache-control': 'no-store' }
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE })
const refused = (status: number, title: string, code: string) =>
  Response.json({ title, code, status, message: title }, { status, headers: NO_STORE })

export interface AnalyticsHost {
  /** The script's address for a page under this top-level page, or undefined for none. */
  scriptFor(rootKey: string | null | undefined): string | undefined
  /** A loader script by its address, or undefined for none. */
  script(pathname: string): string | undefined
  /**
   * What a front end built apart places (story 626): for the website of this top-level page, or
   * for every website when none is named; undefined where nothing counts. Never a secret.
   */
  forFrontEnd(rootKey: string | undefined): FrontEndAnalytics | undefined
  /** Reads the setup now, on the server that changed it. */
  refresh(): Promise<void>
  /** Answers below `analytics`, for the back office and the remote protocol alike. */
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

/** The tool counting visits, as the Delivery API gives it: its public ID and script, never a key. */
export interface FrontEndAnalytics {
  tool: string
  name: string
  /** The tool's first ID, such as the site in Plausible. */
  id: string | null
  /** The loader's path on this site. */
  path: string
  consent: 'banner' | 'always'
}

export interface AnalyticsOptions {
  db: Db
  config: {
    analytics: AnalyticsConfig
    allowPrivateAddresses: boolean
  }
  cache: PublishedCache
  redirects: RedirectRepository
  nodes: NodeLookup
  /** Whether what visitors search for is counted (story 603), for Insights' list. */
  searchesCounted(): Promise<boolean>
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
  env?: Env
  ttlMs?: number
  /** For tests: how the tool is reached before the address is checked. */
  fetch?: typeof fetch
}

export async function createAnalytics(options: AnalyticsOptions): Promise<AnalyticsHost> {
  const { db, config, cache, redirects, nodes } = options
  const ttl = options.ttlMs ?? SETUPS_TTL_MS
  const consent = config.analytics.consent ?? 'banner'
  const busyUntil = new Map<string, number>()
  const outbound = (input: string | URL | Request, init?: RequestInit) =>
    pinnedFetch(input, init, {
      allowPrivateAddresses: config.allowPrivateAddresses,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    })

  let current: Setups = { connections: new Map(), off: new Set(), readAt: 0 }
  let reading: Promise<void> | undefined

  const build = async (): Promise<Setups> => {
    const next: Setups = { connections: new Map(), off: new Set(), readAt: Date.now() }
    if (config.analytics.tools.length === 0) return next
    const stored = await readStored(db)
    for (const tool of config.analytics.tools) {
      const kept = stored.connections.get(tool.id)
      if (!kept) continue
      next.connections.set(tool.id, {
        tool: boundedAnalytics(tool),
        values: valuesOf(tool, kept.values),
        ...(kept.refused ? { refused: kept.refused } : {}),
      })
    }
    next.off = new Set(stored.counting.off.map((key) => key.toLowerCase()))
    const chosen = stored.counting.tool ? next.connections.get(stored.counting.tool) : undefined
    if (chosen && !chosen.tool.problem(chosen.values)) {
      next.counting = { tool: chosen.tool, values: chosen.values }
      const body = loaderScript(next.counting, consent)
      next.script = { path: `${ANALYTICS_SCRIPT_PATH}/${hashOf(body).slice(0, 16)}.js`, body }
    }
    return next
  }

  const load = () => {
    reading ??= build()
      .then((next) => {
        current = next
      })
      .catch((error) => log.warning('The analytics setup could not be read: {error}', { error }))
      .finally(() => {
        reading = undefined
      })
    return reading
  }
  const fresh = () => {
    if (Date.now() - current.readAt >= ttl) void load()
    return current
  }
  const refresh = async () => {
    await reading
    await load()
  }
  await load()

  /** The tool counting a page under this top-level page, or undefined where it is left out. */
  const setupFor = (setups: Setups, rootKey: string | null | undefined) =>
    rootKey && setups.off.has(rootKey.toLowerCase()) ? undefined : setups.counting

  const audit = (request: Request, principal: Principal, action: string, detail: string) =>
    recordAudit(db, {
      category: 'settings',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Analytics',
      entityName: null,
      detail,
      ...options.clientAddress(request),
    })

  async function websites(): Promise<Website[]> {
    return websitesIn(await cache.snapshot())
  }

  /** The website named by key, host or name, from those given. */
  const websiteNamed = (all: Website[], asked: string) => {
    const name = asked.trim().toLowerCase()
    return all.find(
      (w) => w.key === name || w.hosts.includes(name) || w.name.toLowerCase() === name,
    )
  }

  /** The website a request names by key, host or name; undefined for every website. */
  async function websiteAsked(url: URL): Promise<Website | undefined | Response> {
    const asked = text(url.searchParams.get('website')).toLowerCase()
    if (!asked) return undefined
    return (
      websiteNamed(await websites(), asked) ??
      refused(404, `There is no website called ${asked}.`, 'not-found')
    )
  }

  /** Keeps why the tool refused its IDs, or forgets it once it answers; Settings marks it. */
  async function noteRefusal(toolId: string, refusal: AnalyticsFailureView | undefined) {
    const had = current.connections.get(toolId)
    if (!had || had.refused?.message === refusal?.message) return
    const { connections } = await readStored(db)
    const kept = connections.get(toolId)
    if (!kept) return
    const { refused: _, ...rest } = kept
    await writeKey(
      db,
      `${CONNECTION_KEY}.${toolId}`,
      refusal ? { ...rest, refused: refusal } : rest,
    )
    await refresh()
  }

  /** Runs a question past the answers kept, asking the tool only when they are old. */
  async function asked<T>(
    setup: ActiveSetup,
    question: unknown,
    ask: () => Promise<T>,
  ): Promise<Answered<T>> {
    const identity = identityOf(setup)
    const hash = hashOf(JSON.stringify([identity, question]))
    const kept = await keptFigures(db, hash)
    const keptAnswer = kept
      ? { answer: JSON.parse(kept.answer) as T, askedAt: kept.askedAt.toISOString() }
      : {}
    if (kept && Date.now() - kept.askedAt.getTime() < FIGURES_FRESH_MS) return keptAnswer
    const problem = (failure: AnalyticsFailure, message: string): Answered<T> => ({
      ...keptAnswer,
      problem: { failure, message },
    })
    if ((busyUntil.get(identity) ?? 0) > Date.now())
      return problem('busy', `${setup.tool.name} has had too many requests.`)
    try {
      const found = await ask()
      const at = new Date()
      await keepFigures(db, hash, JSON.stringify(found), at)
      await noteRefusal(setup.tool.id, undefined)
      return { answer: found, askedAt: at.toISOString() }
    } catch (error) {
      if (error instanceof AnalyticsError) {
        if (error.failure === 'busy') busyUntil.set(identity, Date.now() + BUSY_MS)
        if (REFUSALS.includes(error.failure))
          await noteRefusal(setup.tool.id, { failure: error.failure, message: error.message })
        log.warning('{tool} did not answer: {failure}', {
          tool: setup.tool.name,
          failure: error.failure,
        })
        return problem(error.failure, error.message)
      }
      if (error instanceof OutboundRefused) return problem('failed', error.message)
      throw error
    }
  }

  const call = () => ({ signal: new AbortController().signal, fetch: outbound as typeof fetch })

  // Setup, as Settings and `analytics show`, `set`, `clear`, `count`, `leave-out`, `put-back` and
  // `check` use it.

  async function setupView() {
    await refresh()
    const setups = current
    const all = await websites()
    return {
      tools: config.analytics.tools.map((tool) => {
        const connection = setups.connections.get(tool.id)
        const values = connection?.values ?? {}
        const setUp = Boolean(connection) && !tool.problem(values)
        return {
          id: tool.id,
          name: tool.name,
          fields: tool.fields,
          secret: tool.secret ?? null,
          values,
          setUp,
          connected: setUp && !connection?.refused,
          refused: connection?.refused ?? null,
          reads: setUp && tool.reads(values),
        }
      }),
      consent,
      counting: setups.counting
        ? { id: setups.counting.tool.id, name: setups.counting.tool.name }
        : null,
      // With one website there is nothing to leave out.
      websites: all.length > 1 ? all.map((w) => ({ ...w, counted: !setups.off.has(w.key) })) : [],
    }
  }

  const toolNamed = (id: string) => config.analytics.tools.find((t) => t.id === id)

  async function connect(request: Request, principal: Principal, id: string) {
    const tool = toolNamed(id)
    if (!tool) return refused(404, `This site has no analytics tool called ${id}.`, 'not-found')
    const body = (await request.json().catch(() => undefined)) as
      | { values?: Record<string, unknown> }
      | undefined
    if (!body || typeof body !== 'object') return refused(400, 'Expected IDs.', 'bad-request')
    const given = body.values ?? {}
    const values: Record<string, string> = {}
    for (const field of tool.fields)
      if (text(given[field.id])) values[field.id] = text(given[field.id])
    if (Object.keys(values).length === 0) return disconnect(request, principal, id)
    for (const field of tool.fields)
      if (!field.optional && !values[field.id])
        return refused(400, `Enter the ${field.label}.`, 'bad-request')
    const problem = tool.problem(values)
    if (problem) return refused(400, problem, 'bad-request')
    await writeKey(db, `${CONNECTION_KEY}.${tool.id}`, { values })
    const { counting } = await readStored(db)
    // The first tool connected counts, until another is chosen.
    if (!counting.tool || !current.connections.has(counting.tool))
      await writeKey(db, COUNTING_KEY, { ...counting, tool: tool.id })
    const shown = Object.entries(values)
      .map(
        ([field, value]) => `${tool.fields.find((f) => f.id === field)?.label ?? field} ${value}`,
      )
      .join(', ')
    await audit(request, principal, 'Save', `${tool.name}, ${shown}`)
    return answer(await setupView())
  }

  async function disconnect(request: Request, principal: Principal, id: string) {
    const tool = toolNamed(id)
    if (!tool) return refused(404, `This site has no analytics tool called ${id}.`, 'not-found')
    await writeKey(db, `${CONNECTION_KEY}.${tool.id}`, undefined)
    const { counting } = await readStored(db)
    if (counting.tool === tool.id) {
      const { tool: _, ...rest } = counting
      await writeKey(db, COUNTING_KEY, rest)
    }
    await audit(request, principal, 'Clear', `${tool.name} removed`)
    return answer(await setupView())
  }

  async function count(request: Request, principal: Principal) {
    const body = (await request.json().catch(() => undefined)) as
      | { tool?: unknown; websites?: Record<string, unknown> }
      | undefined
    if (!body || typeof body !== 'object') return refused(400, 'Expected a tool.', 'bad-request')
    await refresh()
    const { counting } = await readStored(db)
    const next: StoredCounting = { ...counting, off: [...counting.off] }
    const said: string[] = []
    if (body.tool !== undefined) {
      const id = text(body.tool)
      const tool = toolNamed(id)
      if (!tool) return refused(404, `This site has no analytics tool called ${id}.`, 'not-found')
      const connection = current.connections.get(tool.id)
      if (!connection || tool.problem(connection.values))
        return refused(409, `Connect ${tool.name} first.`, 'conflict')
      if (counting.tool !== tool.id) said.push(`counts visits with ${tool.name}`)
      next.tool = tool.id
    }
    if (body.websites && typeof body.websites === 'object') {
      const all = await websites()
      for (const [asked, counted] of Object.entries(body.websites)) {
        const website = websiteNamed(all, asked)
        if (!website) return refused(404, `There is no website called ${asked}.`, 'not-found')
        const off = next.off.includes(website.key)
        if (counted === false && !off && all.length < 2)
          return refused(
            409,
            'Only a site with more than one website can leave one out.',
            'conflict',
          )
        if (counted === false && !off) {
          next.off.push(website.key)
          said.push(`${website.hosts[0] ?? website.name} left out`)
        } else if (counted !== false && off) {
          next.off = next.off.filter((k) => k !== website.key)
          said.push(`${website.hosts[0] ?? website.name} put back`)
        }
      }
    }
    if (said.length > 0) {
      await writeKey(db, COUNTING_KEY, next)
      await audit(request, principal, 'Save', said.join(', '))
    }
    return answer(await setupView())
  }

  async function check(url: URL) {
    await refresh()
    const asked = text(url.searchParams.get('tool'))
    const setUp = [...current.connections.values()].filter((c) => !c.tool.problem(c.values))
    const connection = asked
      ? current.connections.get(asked)
      : (current.counting ?? (setUp.length === 1 ? setUp[0] : undefined))
    if (asked && !toolNamed(asked))
      return refused(404, `This site has no analytics tool called ${asked}.`, 'not-found')
    if (!connection || connection.tool.problem(connection.values))
      return refused(
        409,
        asked
          ? `Connect ${toolNamed(asked)?.name} first.`
          : setUp.length > 1
            ? 'Name the tool to check.'
            : 'Connect a tool first.',
        'conflict',
      )
    const { tool, values } = connection
    const base = {
      tool: { id: tool.id, name: tool.name },
      counts: current.counting?.tool.id === tool.id,
    }
    if (!tool.reads(values))
      return answer({
        ...base,
        ok: true,
        reads: false,
        message: `Connected. ${needsOf(tool) ?? 'Figures need an API key'}.`,
      })
    try {
      await tool.check(values, call())
      await noteRefusal(tool.id, undefined)
      return answer({ ...base, ok: true, reads: true, message: 'Connected.' })
    } catch (error) {
      const message =
        error instanceof AnalyticsError || error instanceof OutboundRefused
          ? error.message
          : `${tool.name} could not be checked.`
      const failure = error instanceof AnalyticsError ? error.failure : 'failed'
      if (REFUSALS.includes(failure)) await noteRefusal(tool.id, { failure, message })
      return answer({ ...base, ok: false, reads: false, failure, message })
    }
  }

  // Figures.

  function daysAsked(url: URL): number | Response {
    const days = Number(url.searchParams.get('days') ?? 30)
    return (ANALYTICS_DAYS as readonly number[]).includes(days)
      ? days
      : refused(400, `The period is ${ANALYTICS_DAYS.join(', ')} days.`, 'bad-request')
  }

  /** The page a request names: by its key, or a path it is published at. */
  async function pageAsked(ref: string): Promise<PublishedContent | undefined> {
    const snapshot = await cache.snapshot()
    const asked = ref.trim()
    if (/^[0-9a-f-]{32,36}$/i.test(asked)) {
      for (const view of snapshot.views.values()) {
        const found = view.byKey.get(normaliseUuid(asked))
        if (found) return found
      }
      return undefined
    }
    const path = `/${asked.replace(/^\/+/, '')}`.replace(/(.)\/+$/, '$1').toLowerCase()
    for (const view of snapshot.views.values())
      for (const content of view.byKey.values()) {
        const at = addressOf(content.url)
        if (at && at.path.replace(/(.)\/+$/, '$1').toLowerCase() === path) return content
      }
    return undefined
  }

  /** Every address a page is visited at, now and before it was renamed. */
  async function addressesOf(key: string): Promise<PageAddress[]> {
    const snapshot = await cache.snapshot()
    const out: PageAddress[] = []
    for (const view of snapshot.views.values()) {
      const content = view.byKey.get(key.toLowerCase())
      const at = content ? addressOf(content.url) : undefined
      if (at) out.push({ ...at, culture: content?.cultures.length ? view.culture : null })
    }
    const earlier = await redirects.byDocument(key, { take: 50 })
    for (const rule of earlier.items) {
      if (rule.source !== 'tracked' || rule.matchKind !== 'exact') continue
      const domains = rule.rootKey
        ? snapshot.domains.filter(
            (d) =>
              snapshot.domainRoots.get(d.nodeId)?.toLowerCase() === rule.rootKey?.toLowerCase() &&
              !d.isWildcard &&
              (d.isoCode === null ||
                !rule.culture ||
                d.isoCode.toLowerCase() === rule.culture.toLowerCase()),
          )
        : []
      const until = rule.createDate.toISOString().slice(0, 10)
      const culture = rule.culture
      if (domains.length === 0) out.push({ path: rule.pattern, culture, until })
      for (const d of domains) {
        const [host = '', ...prefix] = d.domainName.split('/')
        const path = `${prefix.length ? `/${prefix.join('/')}` : ''}${rule.pattern}`.replace(
          /\/{2,}/g,
          '/',
        )
        out.push({ host: host.toLowerCase(), path, culture, until })
      }
    }
    const seen = new Set<string>()
    return out.filter((a) => {
      const id = `${a.host ?? ''}${a.path}|${a.culture ?? ''}`
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
  }

  async function page(url: URL, principal: Principal) {
    const days = daysAsked(url)
    if (days instanceof Response) return days
    const ref = text(url.searchParams.get('page'))
    if (!ref) return refused(400, 'Name the page.', 'bad-request')
    const content = await pageAsked(ref)
    const key = content?.key ?? (/^[0-9a-f-]{32,36}$/i.test(ref) ? normaliseUuid(ref) : undefined)
    const chain = key ? (await nodes.documents([key])).get(key.toLowerCase()) : undefined
    if (!key || !chain || !canReadDocumentAt(principal, chain.chain, chain.trashed))
      return refused(404, 'There is no such page, or you may not open it.', 'not-found')
    const setups = fresh()
    const snapshot = await cache.snapshot()
    if (!setups.counting) return refused(409, 'No tool counts visits.', 'conflict')
    const setup = setupFor(setups, rootOf(snapshot, key) ?? chain.chain[0])
    if (!setup) return refused(409, 'Visits to this website are not counted.', 'conflict')
    const periods = analyticsPeriods(days)
    const base = {
      page: { key, name: content?.name ?? null },
      tool: setup.tool.name,
      needs: needsOf(setup.tool),
      days,
      ...periods,
    }
    if (!content)
      return answer({ ...base, published: false, reads: setup.tool.reads(setup.values) })
    const addresses = await addressesOf(key)
    const culture = text(url.searchParams.get('culture')).toLowerCase()
    const cultures = [
      ...new Set(addresses.map((a) => a.culture).filter((c): c is string => Boolean(c))),
    ]
    const chosen = culture
      ? addresses.filter((a) => (a.culture ?? '').toLowerCase() === culture)
      : addresses
    const shown = {
      ...base,
      published: true,
      reads: setup.tool.reads(setup.values),
      cultures,
      culture: culture || null,
      addresses: chosen,
    }
    if (!shown.reads || chosen.length === 0) return answer(shown)
    const query = {
      addresses: chosen.map(({ host, path }) => (host ? { host, path } : { path })),
      ...periods,
    }
    const found = await asked<AnalyticsPageFigures>(setup, ['page', query], () =>
      setup.tool.page(setup.values, query, call()),
    )
    return answer({
      ...shown,
      figures: found.answer ?? null,
      askedAt: found.askedAt ?? null,
      problem: found.problem ?? null,
    })
  }

  async function top(url: URL, principal: Principal) {
    const days = daysAsked(url)
    if (days instanceof Response) return days
    const website = await websiteAsked(url)
    if (website instanceof Response) return website
    const take = Math.min(
      Number(url.searchParams.get('take') ?? TOP_SHOWN) || TOP_SHOWN,
      MOST_SHOWN,
    )
    const setups = fresh()
    const all = await websites()
    const periods = analyticsPeriods(days)
    // The tool that counts is asked once, kept to one website by its domains where one is chosen.
    const counted = all.filter((w) => !setups.off.has(w.key))
    const asking: Array<{ setup: ActiveSetup; hosts: string[] }> = []
    const setup = setups.counting
    if (setup?.tool.reads(setup.values) && (!website || !setups.off.has(website.key)))
      asking.push({ setup, hosts: website ? website.hosts : [] })
    if (asking.length === 0)
      return answer({
        ...periods,
        days,
        pages: [],
        others: null,
        reads: false,
        needs: setup ? needsOf(setup.tool) : null,
        websites: all.length > 1 ? counted : [],
      })

    const snapshot = await cache.snapshot()
    const pageAt = new Map<string, { content: PublishedContent; culture: string | null }>()
    // A tool that answers without the host is matched by the path alone.
    const atPath = new Map<string, { content: PublishedContent; culture: string | null }>()
    for (const view of snapshot.views.values())
      for (const content of view.byKey.values()) {
        const at = addressOf(content.url)
        if (!at) continue
        const id = `${at.host ?? ''}${at.path}`.toLowerCase()
        const found = { content, culture: content.cultures.length ? view.culture : null }
        if (!pageAt.has(id)) pageAt.set(id, found)
        if (!atPath.has(at.path.toLowerCase())) atPath.set(at.path.toLowerCase(), found)
      }
    const rows: AnalyticsTopAddress[] = []
    const problems: AnalyticsFailureView[] = []
    let askedAt: string | undefined
    for (const { setup, hosts } of asking) {
      const query = { hosts, ...periods, take: take * 4 }
      const found = await asked<AnalyticsTopAddress[]>(setup, ['top', query], () =>
        setup.tool.top(setup.values, query, call()),
      )
      rows.push(...(found.answer ?? []))
      if (found.problem) problems.push(found.problem)
      if (found.askedAt && (!askedAt || found.askedAt < askedAt)) askedAt = found.askedAt
    }
    const byPage = new Map<
      string,
      {
        content: PublishedContent
        culture: string | null
        views: number
        visitors: number
        viewsBefore: number
        path: string
        host?: string
      }
    >()
    const others: AnalyticsTopAddress[] = []
    for (const row of rows) {
      const found =
        pageAt.get(`${row.host ?? ''}${row.path}`.toLowerCase()) ??
        (row.host ? pageAt.get(row.path.toLowerCase()) : atPath.get(row.path.toLowerCase()))
      if (!found) {
        others.push(row)
        continue
      }
      const { content, culture } = found
      const had = byPage.get(content.key)
      if (had) {
        had.views += row.views
        had.visitors += row.visitors
        had.viewsBefore += row.viewsBefore
      } else
        byPage.set(content.key, {
          content,
          culture,
          views: row.views,
          visitors: row.visitors,
          viewsBefore: row.viewsBefore,
          path: row.path,
          ...(row.host ? { host: row.host } : {}),
        })
    }
    const chains = await nodes.documents([...byPage.keys()])
    const pages = [...byPage.values()]
      .filter(({ content }) => {
        const node = chains.get(content.key.toLowerCase())
        return node !== undefined && canReadDocumentAt(principal, node.chain, node.trashed)
      })
      .sort((a, b) => b.views - a.views)
      .slice(0, take)
      .map(({ content, ...figures }) => ({ key: content.key, name: content.name, ...figures }))
    const everywhere = principal.startNodes.document.root
    return answer({
      ...periods,
      days,
      reads: true,
      tools: [...new Set(asking.map((a) => a.setup.tool.name))],
      websites: all.length > 1 ? counted : [],
      website: website ?? null,
      pages,
      others: everywhere ? others.sort((a, b) => b.views - a.views).slice(0, take) : null,
      askedAt: askedAt ?? null,
      problem: problems[0] ?? null,
    })
  }

  async function status() {
    return answer({
      setUp: fresh().counting !== undefined,
      searches: await options.searchesCounted(),
    })
  }

  return {
    scriptFor(rootKey) {
      const setups = fresh()
      return setupFor(setups, rootKey) ? setups.script?.path : undefined
    },
    script: (pathname) => {
      const { script } = fresh()
      return script?.path === pathname ? script.body : undefined
    },
    forFrontEnd(rootKey) {
      const setups = fresh()
      const setup = setupFor(setups, rootKey)
      if (!setup || !setups.script) return undefined
      const first = setup.tool.fields[0]?.id
      return {
        tool: setup.tool.id,
        name: setup.tool.name,
        id: (first && setup.values[first]) || null,
        path: setups.script.path,
        consent,
      }
    },
    refresh,
    async handle(request, rest, principal) {
      const url = new URL(request.url)
      const { method } = request
      if (rest === 'status' && method === 'GET') return status()
      if (rest === 'page' && method === 'GET') return page(url, principal)
      if (rest === 'top' && method === 'GET')
        return hasSection(principal, 'insights')
          ? top(url, principal)
          : refused(403, 'You may not see the top pages here', 'forbidden')
      const [area, tool = ''] = rest.split('/')
      if (!['setup', 'check', 'counting', 'connections'].includes(area ?? ''))
        return Response.json({ title: 'Nothing here', status: 404 }, { status: 404 })
      if (!hasSection(principal, 'settings'))
        return refused(403, 'You may not change how visits are counted here', 'forbidden')
      if (area === 'setup' && method === 'GET') return answer(await setupView())
      if (area === 'check' && method === 'POST') return check(url)
      if (area === 'counting' && method === 'PUT') return count(request, principal)
      if (area === 'connections' && tool && method === 'PUT')
        return connect(request, principal, decodeURIComponent(tool))
      if (area === 'connections' && tool && method === 'DELETE')
        return disconnect(request, principal, decodeURIComponent(tool))
      return new Response('Method Not Allowed', { status: 405 })
    },
  }
}
