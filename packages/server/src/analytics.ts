/**
 * Analytics (story 602): the tool a site counts visits with, set up in Settings for every website
 * or for one, its script added to every published page, and its figures beside each page and in
 * Insights. The same answers serve the back office and the remote protocol. docs/analytics.md.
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

const SETUP_KEY = 'Crombolo.Analytics.Setup'
/** How long an answer is used before the tool is asked again. */
export const FIGURES_FRESH_MS = 15 * 60_000
/** How long a server leaves a tool alone after it says it has had too many requests. */
const BUSY_MS = 60_000
/** How stale another server's copy of the setups may be before it reads them again. */
export const SETUPS_TTL_MS = 30_000
export const ANALYTICS_DAYS = [7, 30, 90] as const
const TOP_SHOWN = 25
const MOST_SHOWN = 100

const log = logger('Analytics')

type Env = Record<string, string | undefined>

interface StoredTool {
  tool: string
  values: Record<string, string>
}

type Stored = StoredTool | { off: true }

export type SetupSource = 'config' | 'environment' | 'settings'

/** A setup in force: the tool, every value it needs, and where it was given. */
export interface ActiveSetup {
  tool: AnalyticsProvider
  values: AnalyticsSetup
  source: SetupSource
  /** The website it is for; undefined for every website. */
  website?: string
}

/** A top-level page with a domain of its own. */
export interface Website {
  key: string
  name: string
  hosts: string[]
}

/** The variable a field is given by: `CROMBOLO_ANALYTICS_SITE`. */
export const fieldVariable = (id: string): string =>
  `CROMBOLO_ANALYTICS_${id.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`
export const TOOL_VARIABLE = 'CROMBOLO_ANALYTICS_TOOL'

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const keyFor = (website?: string) =>
  website ? `${SETUP_KEY}.${normaliseUuid(website)}` : SETUP_KEY
const valuesOf = (tool: AnalyticsProvider, values: AnalyticsSetup) =>
  Object.fromEntries(
    tool.fields.filter((f) => text(values[f.id])).map((f) => [f.id, text(values[f.id])]),
  )

/** The setup the config or the environment gives every website, if either does. Pure. */
export function fixedSetup(config: AnalyticsConfig, env: Env): ActiveSetup | undefined {
  const inConfig = config.tools.find((tool) => tool.setup)
  if (inConfig?.setup)
    return { tool: boundedAnalytics(inConfig), values: inConfig.setup, source: 'config' }
  const named = text(env[TOOL_VARIABLE]).toLowerCase()
  if (!named) return undefined
  const tool = config.tools.find((t) => t.id === named)
  if (!tool) {
    log.warning(
      '{variable} names {tool}, which is not among analytics.tools in crombolo.config.ts',
      {
        variable: TOOL_VARIABLE,
        tool: named,
      },
    )
    return undefined
  }
  const values = Object.fromEntries(
    tool.fields.flatMap((f) =>
      text(env[fieldVariable(f.id)]) ? [[f.id, text(env[fieldVariable(f.id)])]] : [],
    ),
  )
  return { tool: boundedAnalytics(tool), values, source: 'environment' }
}

async function readStored(db: Db): Promise<Map<string, Stored>> {
  const rows = await db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where((eb) => eb.or([eb('key', '=', SETUP_KEY), eb('key', 'like', `${SETUP_KEY}.%`)]))
    .execute()
  const out = new Map<string, Stored>()
  for (const row of rows) {
    try {
      if (row.value)
        out.set(
          row.key === SETUP_KEY ? '' : row.key.slice(SETUP_KEY.length + 1),
          JSON.parse(row.value) as Stored,
        )
    } catch {}
  }
  return out
}

async function writeStored(db: Db, website: string | undefined, stored: Stored | undefined) {
  const key = keyFor(website)
  await db.q.deleteFrom('key_value').where('key', '=', key).execute()
  if (stored)
    await db.q
      .insertInto('key_value')
      .values({ key, value: JSON.stringify(stored), update_date: now(db) })
      .execute()
}

/** Whether any website is set up to count, read from the config and the database alone. */
export async function analyticsInUse(db: Db, config: AnalyticsConfig, env: Env = Bun.env) {
  if (config.tools.length === 0) return false
  if (fixedSetup(config, env)) return true
  for (const stored of (await readStored(db)).values()) if (!('off' in stored)) return true
  return false
}

/** A stored setup, or undefined when its tool is gone. */
function activeOf(
  stored: StoredTool,
  config: AnalyticsConfig,
  website?: string,
): ActiveSetup | undefined {
  const tool = config.tools.find((t) => t.id === stored.tool)
  if (!tool) return undefined
  const values = valuesOf(tool, stored.values)
  return {
    tool: boundedAnalytics(tool),
    values,
    source: 'settings',
    ...(website ? { website } : {}),
  }
}

/** The loader a page loads: it adds the tool's script at once, or once the banner allows it. Pure. */
export function loaderScript(setup: ActiveSetup, consent: 'banner' | 'always'): string {
  const { src, attributes = {} } = setup.tool.script(setup.values)
  const set = Object.entries(attributes)
    .map(([name, value]) => `s.setAttribute(${JSON.stringify(name)},${JSON.stringify(value)});`)
    .join('')
  return `/* ${setup.tool.name}, ${consent === 'always' ? 'at once' : 'once the visitor agrees'} (Crombolo) */
(function(){var c=window.crombolo=window.crombolo||{},on=false;function load(){if(on)return;on=true;var s=document.createElement('script');s.defer=true;s.src=${JSON.stringify(src)};${set}document.head.appendChild(s)}c.analytics={allow:load,refuse:function(){}};${consent === 'always' ? 'load();' : ''}})();
`
}

interface Setups {
  everything?: ActiveSetup
  /** Each website's own, or `off` for one that counts nothing. */
  websites: Map<string, ActiveSetup | 'off'>
  scripts: Map<string, string>
  /** The script's address for each setup, by website key; '' for every website. */
  scriptOf: Map<string, string>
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

export interface AnalyticsFailureView {
  failure: AnalyticsFailure
  message: string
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
  /** Reads the setups now, on the server that changed them. */
  refresh(): Promise<void>
  /** Answers below `analytics`, for the back office and the remote protocol alike. */
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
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
  const env = options.env ?? Bun.env
  const ttl = options.ttlMs ?? SETUPS_TTL_MS
  const consent = config.analytics.consent ?? 'banner'
  const busyUntil = new Map<string, number>()
  const outbound = (input: string | URL | Request, init?: RequestInit) =>
    pinnedFetch(input, init, {
      allowPrivateAddresses: config.allowPrivateAddresses,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    })

  let current: Setups = { websites: new Map(), scripts: new Map(), scriptOf: new Map(), readAt: 0 }
  let reading: Promise<void> | undefined

  const build = async (): Promise<Setups> => {
    const next: Setups = {
      websites: new Map(),
      scripts: new Map(),
      scriptOf: new Map(),
      readAt: Date.now(),
    }
    if (config.analytics.tools.length === 0) return next
    const stored = await readStored(db)
    const own = stored.get('')
    next.everything =
      fixedSetup(config.analytics, env) ??
      (own && !('off' in own) ? activeOf(own, config.analytics) : undefined)
    for (const [website, value] of stored) {
      if (!website) continue
      if ('off' in value) next.websites.set(website, 'off')
      else {
        const active = activeOf(value, config.analytics, website)
        if (active) next.websites.set(website, active)
      }
    }
    const add = (key: string, setup: ActiveSetup) => {
      if (setup.tool.problem(setup.values)) return
      const body = loaderScript(setup, consent)
      const path = `${ANALYTICS_SCRIPT_PATH}/${hashOf(body).slice(0, 16)}.js`
      next.scripts.set(path, body)
      next.scriptOf.set(key, path)
    }
    if (next.everything) add('', next.everything)
    for (const [website, setup] of next.websites) if (setup !== 'off') add(website, setup)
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

  /** The setup a page under this top-level page counts with: its website's, else everything's. */
  const setupFor = (setups: Setups, rootKey: string | null | undefined) => {
    const own = rootKey ? setups.websites.get(rootKey.toLowerCase()) : undefined
    if (own === 'off') return undefined
    return own ?? setups.everything
  }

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

  /** How each website counts: as every website does, by a setup of its own, or not at all. */
  async function ownSetups(all: Website[]) {
    const stored = await readStored(db)
    return all.map((website) => {
      const own = stored.get(website.key)
      return {
        ...website,
        counts: !own ? 'everything' : 'off' in own ? 'off' : 'own',
        values: own && !('off' in own) ? own.values : {},
      }
    })
  }

  /** The website a request names by key, host or name; undefined for every website. */
  async function websiteAsked(url: URL): Promise<Website | undefined | Response> {
    const asked = text(url.searchParams.get('website')).toLowerCase()
    if (!asked) return undefined
    const all = await websites()
    const found = all.find(
      (w) => w.key === asked || w.hosts.includes(asked) || w.name.toLowerCase() === asked,
    )
    return found ?? refused(404, `There is no website called ${asked}.`, 'not-found')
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
      return { answer: found, askedAt: at.toISOString() }
    } catch (error) {
      if (error instanceof AnalyticsError) {
        if (error.failure === 'busy') busyUntil.set(identity, Date.now() + BUSY_MS)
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

  // Setup, as Settings and `analytics show`, `set`, `clear` and `check` use it.

  async function setupView(website: Website | undefined) {
    await refresh()
    const setups = current
    const all = await websites()
    const own = website ? setups.websites.get(website.key) : undefined
    const active = website
      ? own === 'off'
        ? undefined
        : (own ?? setups.everything)
      : setups.everything
    const source = website
      ? own === 'off'
        ? 'off'
        : own
          ? 'settings'
          : 'everything'
      : (active?.source ?? 'none')
    const tool = active?.tool
    return {
      tools: config.analytics.tools.map((t) => ({
        id: t.id,
        name: t.name,
        fields: t.fields,
        secret: t.secret ?? null,
      })),
      consent,
      websites: all.length > 1 ? all : [],
      website: website ?? null,
      source,
      tool: tool ? { id: tool.id, name: tool.name } : null,
      values: tool && active ? valuesOf(tool, active.values) : {},
      secret: tool?.secret ?? null,
      // Each website's own, for Settings' Websites: only with more than one.
      own: all.length > 1 ? await ownSetups(all) : [],
      reads: Boolean(tool && active && tool.reads(active.values)),
      origins: tool && active ? tool.origins(active.values) : [],
    }
  }

  async function save(request: Request, principal: Principal, website: Website | undefined) {
    if (!website && fixedSetup(config.analytics, env))
      return refused(
        409,
        "Analytics is set in the site's configuration, so it can't be changed here.",
        'conflict',
      )
    const body = (await request.json().catch(() => undefined)) as
      | { tool?: unknown; values?: Record<string, unknown>; off?: unknown }
      | undefined
    if (!body || typeof body !== 'object') return refused(400, 'Expected a setup.', 'bad-request')
    if (body.off === true) {
      if (!website)
        return refused(400, 'Only a website can be set to count nothing.', 'bad-request')
      await writeStored(db, website.key, { off: true })
      await audit(request, principal, 'Save', `${website.name} counts nothing`)
      await refresh()
      return answer(await setupView(website))
    }
    const tool = config.analytics.tools.find((t) => t.id === text(body.tool))
    if (!tool) return refused(400, 'Choose a tool.', 'bad-request')
    const given = body.values ?? {}
    const values: Record<string, string> = {}
    for (const field of tool.fields)
      if (text(given[field.id])) values[field.id] = text(given[field.id])
      else if (!field.optional) return refused(400, `Enter the ${field.label}.`, 'bad-request')
    const problem = tool.problem(values)
    if (problem) return refused(400, problem, 'bad-request')
    await writeStored(db, website?.key, { tool: tool.id, values })
    const shown = Object.entries(values)
      .map(([id, value]) => `${tool.fields.find((f) => f.id === id)?.label ?? id} ${value}`)
      .join(', ')
    await audit(
      request,
      principal,
      'Save',
      `${website ? `${website.name}: ` : ''}${tool.name}${shown ? `, ${shown}` : ''}`,
    )
    await refresh()
    return answer(await setupView(website))
  }

  async function clear(request: Request, principal: Principal, website: Website | undefined) {
    if (!website && fixedSetup(config.analytics, env))
      return refused(
        409,
        "Analytics is set in the site's configuration, so it can't be changed here.",
        'conflict',
      )
    await writeStored(db, website?.key, undefined)
    await audit(
      request,
      principal,
      'Clear',
      website ? `${website.name}'s own setup removed` : 'setup removed',
    )
    await refresh()
    return answer(await setupView(website))
  }

  async function check(website: Website | undefined) {
    await refresh()
    const setup = setupFor(current, website?.key)
    if (!setup) return refused(409, 'Set up analytics first.', 'conflict')
    const problem = setup.tool.problem(setup.values)
    if (problem) return answer({ ok: false, counts: false, reads: false, message: problem })
    if (!setup.tool.reads(setup.values))
      return answer({
        ok: true,
        counts: true,
        reads: false,
        message: 'Counting. Figures need an API key.',
      })
    try {
      await setup.tool.check(setup.values, call())
      return answer({ ok: true, counts: true, reads: true, message: 'Connected.' })
    } catch (error) {
      const message =
        error instanceof AnalyticsError || error instanceof OutboundRefused
          ? error.message
          : `${setup.tool.name} could not be checked.`
      const failure = error instanceof AnalyticsError ? error.failure : 'failed'
      return answer({ ok: false, counts: true, reads: false, failure, message })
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
    const setup = setupFor(setups, rootOf(snapshot, key) ?? chain.chain[0])
    if (!setup) return refused(409, 'Analytics is not set up for this page.', 'conflict')
    const periods = analyticsPeriods(days)
    const base = {
      page: { key, name: content?.name ?? null },
      tool: setup.tool.name,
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
    // Each setup in use is asked once: everything's for the pages without their own.
    const asking: Array<{ setup: ActiveSetup; hosts: string[] }> = []
    const chosen = website ? [website] : all
    const own = chosen.filter((w) => setups.websites.has(w.key))
    for (const w of own) {
      const setup = setups.websites.get(w.key)
      if (setup && setup !== 'off' && setup.tool.reads(setup.values))
        asking.push({ setup, hosts: w.hosts })
    }
    const everything = setups.everything
    const usesEverything = website ? !setups.websites.has(website.key) : true
    if (everything && usesEverything && everything.tool.reads(everything.values))
      asking.push({ setup: everything, hosts: website ? website.hosts : [] })
    if (asking.length === 0)
      return answer({
        ...periods,
        days,
        pages: [],
        others: null,
        reads: false,
        websites: all.length > 1 ? all : [],
      })

    const snapshot = await cache.snapshot()
    const pageAt = new Map<string, { content: PublishedContent; culture: string | null }>()
    for (const view of snapshot.views.values())
      for (const content of view.byKey.values()) {
        const at = addressOf(content.url)
        if (!at) continue
        const id = `${at.host ?? ''}${at.path}`.toLowerCase()
        if (!pageAt.has(id))
          pageAt.set(id, { content, culture: content.cultures.length ? view.culture : null })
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
        pageAt.get(row.path.toLowerCase())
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
      websites: all.length > 1 ? all : [],
      website: website ?? null,
      pages,
      others: everywhere ? others.sort((a, b) => b.views - a.views).slice(0, take) : null,
      askedAt: askedAt ?? null,
      problem: problems[0] ?? null,
    })
  }

  async function status() {
    const setups = fresh()
    const counting =
      setups.everything !== undefined || [...setups.websites.values()].some((s) => s !== 'off')
    return answer({ setUp: counting, searches: await options.searchesCounted() })
  }

  return {
    scriptFor(rootKey) {
      const setups = fresh()
      const own = rootKey ? setups.websites.get(rootKey.toLowerCase()) : undefined
      if (own === 'off') return undefined
      return own ? setups.scriptOf.get(rootKey?.toLowerCase() ?? '') : setups.scriptOf.get('')
    },
    script: (pathname) => fresh().scripts.get(pathname),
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
      if (rest !== 'setup' && rest !== 'check')
        return Response.json({ title: 'Nothing here', status: 404 }, { status: 404 })
      if (!hasSection(principal, 'settings'))
        return refused(403, 'You may not change how visits are counted here', 'forbidden')
      const website = await websiteAsked(url)
      if (website instanceof Response) return website
      if (rest === 'check' && method === 'POST') return check(website)
      if (rest === 'setup' && method === 'GET') return answer(await setupView(website))
      if (rest === 'setup' && method === 'PUT') return save(request, principal, website)
      if (rest === 'setup' && method === 'DELETE') return clear(request, principal, website)
      return new Response('Method Not Allowed', { status: 405 })
    },
  }
}
