/**
 * Search and sharing on the server: `/sitemap.xml`, `/robots.txt`, the page an
 * unknown address renders, and the backoffice's settings and page preview.
 *
 * Site-wide settings come from `crombolo.config.ts` and may be overridden in the
 * backoffice; an override is stored in `key_value` as JSON, field by field, so
 * clearing one falls back to the config again.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import {
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  SEO_MAPPING_FIELDS,
  type SeoMapping,
  SYSTEM_CONTENT_TYPE_KEYS,
} from '@crombolo/core'
import {
  CommerceHandleRepository,
  ContentTypeRepository,
  type Db,
  readKeyValue,
  SETTINGS_SEO_FILE,
  WorkspaceFileRepository,
  writeKeyValue,
} from '@crombolo/data'
import {
  effectiveMeta,
  type PublishedCache,
  type PublishedContent,
  renderSitemap,
  robotsTxt,
  SEO_ALIASES,
  type SeoSiteDefaults,
  type SitemapEntry,
  sitemapEntries,
  urlsIn,
} from '@crombolo/render'
import { exportSchemaSet, seoMappingProblems, seoMappingProperties } from '@crombolo/schema'
import { createContentTypePort } from './adapters/content.ts'
import { createSchemaFileWriter, schemaFiles } from './adapters/schema-files.ts'
import { type CromboloConfig, contentLocked, type NotFoundRule } from './config.ts'
import { type KeyedItem, readKeyedLines, writeKeyedLines } from './keyed-lines.ts'
import { any, type Gate, type RouteTable, read, routeTable, write } from './route-table.ts'
import {
  inSettingsPlace,
  recordSettingsEdit,
  type SettingsScope,
  settingsPlace,
} from './settings-edits.ts'
import { CARRIED_SEO_FIELDS } from './settings-files.ts'
import { servingWorkspace } from './workspace-site-scope.ts'
import { currentWorkspace, lockedRefusal } from './workspaces.ts'

export const SEO_SETTINGS_KEY = 'Crombolo.Seo.Settings'

export interface SeoSettings {
  sitemap: boolean
  indexable: boolean
  robotsTxt: string
  siteName: string
  titleSuffix: string
  defaultImage: string
  notFoundPage: NotFoundRule[]
  /** Story 636: what a server on an older release answers while the site is upgraded. */
  holdingPage: NotFoundRule[]
}

export type SeoSettingsOverrides = { [K in keyof SeoSettings]?: SeoSettings[K] | null }

export type SettingSource = 'backoffice' | 'config' | 'default'

export const DEFAULT_ROBOTS_TXT = 'User-agent: *\nAllow: /'

const FIELDS = [
  'sitemap',
  'indexable',
  'robotsTxt',
  'siteName',
  'titleSuffix',
  'defaultImage',
  'notFoundPage',
  'holdingPage',
] as const satisfies ReadonlyArray<keyof SeoSettings>

/** How long a node trusts the settings it read; another node's save shows within this. */
const SETTINGS_TTL_MS = 10_000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The scheme and host the visitor used: a proxy's forwarded values first, then
 * the request's own, then the configured public address.
 */
export function originOf(request: Request, config: Pick<CromboloConfig, 'applicationUrl'>): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  try {
    const url = new URL(request.url)
    const host = forwardedHost || request.headers.get('host') || url.host
    const proto = forwardedProto || url.protocol.replace(/:$/, '')
    if (host) return `${proto}://${host}`
  } catch {
    // A request without an absolute URL falls through to the configured address.
  }
  return config.applicationUrl.replace(/\/$/, '')
}

/**
 * The origin visitors' addresses are written against: the site's public address
 * when it is served by an app elsewhere (`seo.publicUrl`), else the request's.
 * Never for anything the CMS itself answers, such as sign-in callbacks.
 */
export function publicOrigin(
  request: Request,
  config: Pick<CromboloConfig, 'applicationUrl' | 'seo'>,
): string {
  const configured = config.seo.publicUrl?.trim()
  if (configured && /^https?:\/\/[^/]+/i.test(configured)) return configured.replace(/\/+$/, '')
  return originOf(request, config)
}

/** A page's search and sharing details as an app writes its head tags (story 055). */
export interface SeoDetails {
  /** The `<title>`, suffix included. */
  title: string
  description: string | null
  image: { url: string; width: number | null; height: number | null } | null
  canonical: string | null
  /** `noindex` when search engines are asked to leave the page out; otherwise null. */
  robots: string | null
  alternates: Array<{ culture: string; url: string }>
  xDefault: string | null
  siteName: string
}

/** Refusal text for a settings body, or the overrides it sets. */
export function parseSettingsBody(
  body: unknown,
): { ok: true; overrides: SeoSettingsOverrides } | { ok: false; message: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return { ok: false, message: 'Expected an object of settings.' }
  const input = body as Record<string, unknown>
  const out: SeoSettingsOverrides = {}
  for (const field of FIELDS) {
    if (!(field in input)) continue
    const value = input[field]
    if (value === null) {
      out[field] = null
      continue
    }
    switch (field) {
      case 'sitemap':
      case 'indexable':
        if (typeof value !== 'boolean')
          return { ok: false, message: `${field} must be true or false.` }
        out[field] = value
        break
      case 'notFoundPage':
      case 'holdingPage': {
        const rules = parseRules(value)
        if (!rules)
          return {
            ok: false,
            message: `Choose a page for each ${field === 'notFoundPage' ? 'not-found' : 'holding page'} rule.`,
          }
        out[field] = rules
        break
      }
      default:
        if (typeof value !== 'string') return { ok: false, message: `${field} must be text.` }
        out[field] = value
    }
  }
  return { ok: true, overrides: out }
}

function parseRules(value: unknown): NotFoundRule[] | undefined {
  if (typeof value === 'string') return UUID.test(value) ? [{ document: value }] : undefined
  if (!Array.isArray(value)) return undefined
  const rules: NotFoundRule[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return undefined
    const { document, host, culture } = item as Record<string, unknown>
    if (typeof document !== 'string' || !UUID.test(document)) return undefined
    const rule: NotFoundRule = { document }
    if (typeof host === 'string' && host.trim()) rule.host = host.trim().toLowerCase()
    if (typeof culture === 'string' && culture.trim()) rule.culture = culture.trim()
    rules.push(rule)
  }
  return rules
}

/** The most specific rule for a request: hostname and language, then either, then neither. */
export function chooseNotFoundRule(
  rules: readonly NotFoundRule[],
  host: string,
  culture: string | null,
): NotFoundRule | undefined {
  const bare = host.toLowerCase().replace(/:\d+$/, '')
  const hostMatches = (r: NotFoundRule) =>
    r.host === undefined || r.host === bare || r.host === host.toLowerCase()
  const cultureMatches = (r: NotFoundRule) =>
    r.culture === undefined || r.culture.toLowerCase() === (culture ?? '').toLowerCase()
  const score = (r: NotFoundRule) => (r.host ? 2 : 0) + (r.culture ? 1 : 0)
  return rules
    .filter((r) => hostMatches(r) && cultureMatches(r))
    .sort((a, b) => score(b) - score(a))[0]
}

export interface DraftModel {
  content: PublishedContent
  contentTypeAlias: string
  published: boolean
  /** The page as visitors see it now, when it is published. */
  live?: PublishedContent
  culture: string | null
}

/** How many products one of the sitemap's files lists (story 570). */
export const PRODUCTS_PER_SITEMAP = 10_000

const xmlText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A sitemap index: each file's address. */
function sitemapIndex(files: readonly string[]): string {
  const items = files.map((file) => `<sitemap><loc>${xmlText(file)}</loc></sitemap>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join('\n')}\n</sitemapindex>\n`
}

/** Products beneath a catalogue, each in the catalogue's other languages too. */
function productSitemap(catalogue: SitemapEntry, handles: readonly string[]): string {
  const under = (url: string, handle: string) =>
    `${url.replace(/\/+$/, '')}/${encodeURIComponent(handle)}`
  const urls = handles.map((handle) => {
    const links = catalogue.alternates
      .map(
        (a) =>
          `<xhtml:link rel="alternate" hreflang="${xmlText(a.culture)}" href="${xmlText(under(a.url, handle))}"/>`,
      )
      .join('')
    return `<url><loc>${xmlText(under(catalogue.url, handle))}</loc>${links}</url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`
}

export interface SeoHostOptions {
  db: Db
  config: CromboloConfig
  cache: PublishedCache
  /** Whether a visitor who is not signed in would be turned away from a page. */
  isProtected(content: PublishedContent): Promise<boolean>
  /** Whether a page type has a template: one with none has no page (story 498). */
  hasTemplate(type: string): boolean
  /** A document's latest saved version, as the preview renders it, if `principal` may read it. */
  draft(key: string, culture: string | null, principal: Principal): Promise<DraftModel | undefined>
  /** Story 543: asked before each write; refuses a content write on a locked site. */
  gate?: Gate
  /** Story 544: the workspace a settings request works in. */
  settingsScope?: SettingsScope
}

export interface SeoHost {
  settings(): Promise<SeoSettingsState>
  /** The settings or the types changed elsewhere in this process: read again when next asked for. */
  changed(): void
  /** As a language has them (null: the default): a media item's address is each language's own. */
  siteDefaults(culture?: string | null): Promise<SeoSiteDefaults>
  /**
   * `/sitemap.xml`, or with a published Product catalogue (story 570) an index of
   * `/sitemap-pages.xml` and `/sitemap-products-<n>.xml`, each answered here too.
   */
  sitemap(request: Request, host: string, path?: string): Promise<Response>
  robots(request: Request): Promise<Response>
  notFound(
    host: string,
    pathname: string,
  ): Promise<{ content: PublishedContent; culture: string | null } | undefined>
  /** What `<SeoHead>` would write for a page with no template's fallbacks, as data. */
  details(content: PublishedContent, request: Request): Promise<SeoDetails>
  /** The sitemap's pages for a hostname, as data; undefined when the sitemap is off. */
  sitemapItems(
    request: Request,
    host: string,
  ): Promise<
    | Array<{
        id: string
        url: string
        lastmod: string
        alternates: Array<{ culture: string; url: string }>
      }>
    | undefined
  >
  /** Backoffice routes below `<backoffice>/crombolo/api/seo`. */
  handle(request: Request, subpath: string, principal: Principal): Promise<Response | undefined>
  routes: RouteTable<SeoCall>
}

interface SeoCall {
  request: Request
  principal: Principal
}

/** The site-wide settings in force, what is saved, and where each value comes from. */
export interface SeoSettingsState {
  effective: SeoSettings
  overrides: SeoSettingsOverrides
  sources: Record<keyof SeoSettings, SettingSource>
}

async function readOverrides(db: Db): Promise<SeoSettingsOverrides> {
  const raw = await readKeyValue(db, SEO_SETTINGS_KEY)
  if (!raw) return {}
  const parsed = parseSettingsBody(safeJson(raw))
  return parsed.ok ? parsed.overrides : {}
}

function resolveSettings(
  config: Pick<CromboloConfig, 'siteName' | 'seo'>,
  overrides: SeoSettingsOverrides,
): SeoSettingsState {
  const configured: Partial<SeoSettings> = {}
  for (const field of FIELDS) {
    const value = config.seo?.[field]
    if (value === undefined) continue
    if (field === 'notFoundPage' || field === 'holdingPage')
      configured[field] = parseRules(value) ?? []
    else (configured as Record<string, unknown>)[field] = value
  }
  const effective: SeoSettings = {
    sitemap: true,
    indexable: true,
    robotsTxt: DEFAULT_ROBOTS_TXT,
    siteName: config.siteName,
    titleSuffix: '',
    defaultImage: '',
    notFoundPage: [],
    holdingPage: [],
  }
  const sources = {} as Record<keyof SeoSettings, SettingSource>
  for (const field of FIELDS) {
    const own = overrides[field]
    if (own !== undefined && own !== null) {
      ;(effective as unknown as Record<string, unknown>)[field] = own
      sources[field] = 'backoffice'
    } else if (configured[field] !== undefined) {
      ;(effective as unknown as Record<string, unknown>)[field] = configured[field]
      sources[field] = 'config'
    } else sources[field] = 'default'
  }
  return { effective, overrides, sources }
}

/** The site-wide settings: each a saved value, else the configuration's, else the default. */
export async function readSeoSettings(
  db: Db,
  config: Pick<CromboloConfig, 'siteName' | 'seo'>,
): Promise<SeoSettingsState> {
  return resolveSettings(config, await readOverrides(db))
}

/**
 * Saves changes to the site-wide settings, a `null` removing a saved value so
 * the configuration applies again; a malformed change is refused, saving nothing.
 */
export async function saveSeoSettings(
  db: Db,
  config: Pick<CromboloConfig, 'siteName' | 'seo'>,
  changes: unknown,
): Promise<{ ok: true; settings: SeoSettingsState } | { ok: false; message: string }> {
  const parsed = parseSettingsBody(changes)
  if (!parsed.ok) return parsed
  const merged: SeoSettingsOverrides = { ...(await readOverrides(db)) }
  for (const field of FIELDS) {
    if (!(field in parsed.overrides)) continue
    const value = parsed.overrides[field]
    if (value === null) delete merged[field]
    else (merged as Record<string, unknown>)[field] = value
  }
  await writeKeyValue(db, SEO_SETTINGS_KEY, JSON.stringify(merged))
  return { ok: true, settings: resolveSettings(config, merged) }
}

const CARRIED = new Set<string>(CARRIED_SEO_FIELDS)

/** Story 544: Main's saved values with the carried ones the file holds in their place. Pure. */
export function withSeoFile(
  shared: SeoSettingsOverrides,
  text: string | null,
): SeoSettingsOverrides {
  const out: SeoSettingsOverrides = { ...shared }
  for (const field of CARRIED_SEO_FIELDS) delete out[field]
  const values: Record<string, unknown> = {}
  for (const item of readKeyedLines(text).values())
    if (CARRIED.has(item.key)) values[item.key] = item.value
  const parsed = parseSettingsBody(values)
  return parsed.ok ? { ...out, ...parsed.overrides } : out
}

/** Story 544: the file with the carried values of `changes` set, a `null` taking one out. Pure. */
export function seoFileWith(text: string | null, changes: SeoSettingsOverrides): string | null {
  const items = readKeyedLines(text)
  for (const field of CARRIED_SEO_FIELDS) {
    if (!(field in changes)) continue
    const value = changes[field]
    if (value === null || value === undefined) items.delete(field)
    else items.set(field, { key: field, value } as KeyedItem)
  }
  return items.size > 0 ? writeKeyedLines(items.values()) : null
}

/** Main's settings, or in a workspace its own carried ones over them (story 544). */
export async function seoSettingsIn(
  db: Db,
  config: Pick<CromboloConfig, 'siteName' | 'seo'>,
  shared: SeoSettingsState,
  workspaceId: number | undefined,
): Promise<SeoSettingsState> {
  if (workspaceId === undefined) return shared
  const own = await new WorkspaceFileRepository(db).held(workspaceId, SETTINGS_SEO_FILE)
  return own ? resolveSettings(config, withSeoFile(shared.overrides, own.text)) : shared
}

export function createSeoHost(options: SeoHostOptions): SeoHost {
  const { db, config, cache } = options
  let memo: { at: number; state: SeoSettingsState } | undefined

  const sharedSettings = async () => {
    if (memo && Date.now() - memo.at < SETTINGS_TTL_MS) return memo.state
    const state = await readSeoSettings(db, config)
    memo = { at: Date.now(), state }
    return state
  }

  /** In a workspace, or on its site, its own carried settings over Main's (story 544). */
  const settings: SeoHost['settings'] = async () =>
    seoSettingsIn(
      db,
      config,
      await sharedSettings(),
      servingWorkspace()?.id ?? currentWorkspace()?.id,
    )

  /**
   * `PUT seo/settings`: what stays with the site is saved to Main; what a change carries is
   * saved in the workspace's file, or in Main as the person's edit, and refused when locked.
   */
  const saveSettings = async (request: Request, principal: Principal): Promise<Response> => {
    const parsed = parseSettingsBody(await request.json().catch(() => undefined))
    if (!parsed.ok) return Response.json({ message: parsed.message }, { status: 400 })
    const carried: SeoSettingsOverrides = {}
    const own: SeoSettingsOverrides = {}
    for (const [field, value] of Object.entries(parsed.overrides))
      (CARRIED.has(field) ? carried : own)[field as keyof SeoSettings] = value as never
    const saveOwn = async () => {
      if (Object.keys(own).length === 0) return
      const saved = await saveSeoSettings(db, config, own)
      if (saved.ok) memo = { at: Date.now(), state: saved.settings }
    }
    if (currentWorkspace()) {
      if (Object.keys(carried).length > 0) {
        const place = settingsPlace(db, SETTINGS_SEO_FILE)
        const refused = await place.write(seoFileWith(await place.read(), carried), principal.id)
        if (refused) return Response.json({ message: refused }, { status: 400 })
      }
      await saveOwn()
      return Response.json(await settings())
    }
    if (contentLocked(config)) {
      const saved = (await sharedSettings()).overrides
      const same = (a: unknown, b: unknown) =>
        JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
      if (CARRIED_SEO_FIELDS.some((f) => f in carried && !same(carried[f], saved[f])))
        return lockedRefusal(config.contentEditedAt ?? null)
      await saveOwn()
      return Response.json(await settings())
    }
    const saved = await recordSettingsEdit(db, SETTINGS_SEO_FILE, principal.id, (tx) =>
      saveSeoSettings(tx, config, parsed.overrides),
    )
    if (!saved.ok) return Response.json({ message: saved.message }, { status: 400 })
    memo = { at: Date.now(), state: saved.settings }
    return Response.json(saved.settings)
  }

  /** A media item's address when given its key, else the address as written. */
  const imageAddress = async (
    value: string,
    culture: string | null,
  ): Promise<string | undefined> => {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    if (!UUID.test(trimmed)) return trimmed
    return (await cache.media?.byKey(trimmed, culture))?.url
  }

  /** Whose types are read: Main's, or a workspace's. */
  const typesHere = () => {
    const workspace = servingWorkspace() ?? currentWorkspace()
    return workspace ? { workspace } : {}
  }
  let typesMemo: { at: number; types: Record<string, SeoMapping> } | undefined
  const storedMappings = async (): Promise<Record<string, SeoMapping>> => {
    const scope = typesHere()
    if (scope.workspace) return new ContentTypeRepository(db, scope).seoMappings()
    if (!typesMemo || Date.now() - typesMemo.at >= SETTINGS_TTL_MS)
      typesMemo = {
        at: Date.now(),
        types: await new ContentTypeRepository(db).seoMappings().catch(() => ({})),
      }
    return typesMemo.types
  }
  /** Each type's `[seo]` values (story 317), a fixed image as its address in a language. */
  const typeMappings = async (culture: string | null): Promise<Record<string, SeoMapping>> => {
    const stored = await storedMappings()
    const types: Record<string, SeoMapping> = {}
    for (const [alias, mapping] of Object.entries(stored)) {
      const image =
        mapping.image && UUID.test(mapping.image)
          ? await imageAddress(mapping.image, culture)
          : mapping.image
      types[alias] = { ...mapping, ...(image ? { image } : { image: undefined }) }
    }
    return types
  }

  const siteDefaults: SeoHost['siteDefaults'] = async (culture = null) => {
    const { effective } = await settings()
    return {
      siteName: effective.siteName,
      titleSuffix: effective.titleSuffix || undefined,
      defaultImage: await imageAddress(effective.defaultImage, culture),
      indexable: effective.indexable,
      types: await typeMappings(culture),
    }
  }

  const cacheControl = config.development ? 'no-cache' : 'public, max-age=3600'

  /** The pages a hostname offers search engines, members-only ones left out. */
  const openEntries = async (request: Request, host: string) => {
    const snapshot = await cache.snapshot()
    const entries = sitemapEntries(snapshot, {
      host,
      origin: publicOrigin(request, config),
      hasTemplate: options.hasTemplate,
    })
    const open: typeof entries = []
    for (const entry of entries) if (!(await options.isProtected(entry.content))) open.push(entry)
    return open
  }

  const sitemapItems: SeoHost['sitemapItems'] = async (request, host) => {
    const { effective } = await settings()
    if (!effective.sitemap || !effective.indexable) return undefined
    return (await openEntries(request, host)).map((entry) => ({
      id: entry.content.key,
      url: entry.url,
      lastmod: entry.lastmod.toISOString(),
      alternates: entry.alternates,
    }))
  }

  const details: SeoHost['details'] = async (content, request) => {
    const snapshot = await cache.snapshot()
    const { effective } = await settings()
    const meta = await effectiveMeta(content, {
      origin: publicOrigin(request, config),
      alternates: urlsIn(snapshot, content.key),
      site: await siteDefaults(content.culture),
    })
    // A size only when the image is a media item: the page's own, or a site default given by key.
    const media =
      meta.image.source === 'page'
        ? (await content.media(SEO_ALIASES.image))[0]?.media
        : meta.image.source === 'site' && UUID.test(effective.defaultImage.trim())
          ? await cache.media?.byKey(effective.defaultImage.trim(), content.culture)
          : undefined
    const size = (alias: string) => {
      const value = Number(media?.value(alias))
      return media && Number.isFinite(value) && value > 0 ? value : null
    }
    return {
      title: meta.fullTitle,
      description: meta.description.value ?? null,
      image: meta.image.value
        ? { url: meta.image.value, width: size('umbracoWidth'), height: size('umbracoHeight') }
        : null,
      canonical: meta.canonical.value ?? null,
      robots: meta.noindex.value ? 'noindex' : null,
      alternates: meta.alternates,
      xDefault: meta.xDefault ?? null,
      siteName: meta.siteName,
    }
  }

  const sitemap: SeoHost['sitemap'] = async (request, host, path = '/sitemap.xml') => {
    const { effective } = await settings()
    const missing = () =>
      new Response('Not Found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    if (!effective.sitemap || !effective.indexable) return missing()
    const xml = (body: string) =>
      new Response(body, {
        headers: {
          'content-type': 'application/xml; charset=utf-8',
          'cache-control': cacheControl,
        },
      })
    const open = await openEntries(request, host)
    // Story 570: the first open catalogue in tree order holds every product's address.
    const catalogue = options.config.commerce
      ? open.find((entry) => entry.content.contentType.alias === PRODUCT_CATALOGUE_TYPE_ALIAS)
      : undefined
    if (!catalogue) return path === '/sitemap.xml' ? xml(renderSitemap(open)) : missing()
    const handles = new CommerceHandleRepository(options.db)
    const files = Math.ceil((await handles.count('product')) / PRODUCTS_PER_SITEMAP)
    const origin = publicOrigin(request, options.config).replace(/\/+$/, '')
    if (path === '/sitemap.xml')
      return xml(
        sitemapIndex([
          `${origin}/sitemap-pages.xml`,
          ...Array.from({ length: files }, (_, i) => `${origin}/sitemap-products-${i + 1}.xml`),
        ]),
      )
    if (path === '/sitemap-pages.xml') return xml(renderSitemap(open))
    const n = Number(/^\/sitemap-products-(\d+)\.xml$/.exec(path)?.[1] ?? 0)
    if (n < 1 || n > files) return missing()
    const page = await handles.page('product', (n - 1) * PRODUCTS_PER_SITEMAP, PRODUCTS_PER_SITEMAP)
    return xml(
      productSitemap(
        catalogue,
        page.map((row) => row.handle),
      ),
    )
  }

  const robots: SeoHost['robots'] = async (request) => {
    const { effective } = await settings()
    const text = robotsTxt(effective.robotsTxt, {
      origin: publicOrigin(request, config),
      indexable: effective.indexable,
      sitemap: effective.sitemap,
    })
    return new Response(text, {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': cacheControl },
    })
  }

  const notFound: SeoHost['notFound'] = async (host, pathname) => {
    const { effective } = await settings()
    if (effective.notFoundPage.length === 0) return undefined
    const culture = await cache.cultureFor(host, pathname)
    const rule = chooseNotFoundRule(effective.notFoundPage, host, culture)
    if (!rule) return undefined
    const content = await cache.byKey(rule.document, culture)
    return content ? { content, culture } : undefined
  }

  /** Whether a content type has the "Search & sharing" fields, itself or by composition. */
  const composesSeoFields = async (alias: string): Promise<boolean> => {
    const repo = new ContentTypeRepository(db, typesHere())
    const seen = new Set<string>()
    let pending = [(await repo.byAlias(alias))?.key].filter((k): k is string => Boolean(k))
    while (pending.length > 0) {
      const next: string[] = []
      for (const key of pending) {
        const normal = key.toLowerCase()
        if (normal === SYSTEM_CONTENT_TYPE_KEYS.SeoFields) return true
        if (seen.has(normal)) continue
        seen.add(normal)
        const type = await repo.byKey(key)
        for (const c of type?.compositions ?? []) next.push(c.contentTypeKey)
      }
      pending = next
    }
    return false
  }

  /** What the card needs to set a value for every page of the type (story 317). */
  const mappingFor = async (alias: string, principal: Principal) => {
    const scope = typesHere()
    const repo = new ContentTypeRepository(db, scope)
    const type = await repo.byAlias(alias)
    if (!type) return null
    const canEdit = hasSection(principal, 'settings')
    const schemaType = canEdit
      ? await exportSchemaSet(db, '0', scope).then((set) => {
          const found = set.contentTypes.find((t) => t.alias === type.alias)
          return found ? seoMappingProperties(set, found) : []
        })
      : []
    return {
      canEdit,
      properties: schemaType,
      type: {
        alias: type.alias,
        name: type.name,
        seo: type.seo ?? {},
        // Not where the files are read-only: a type changes there with a deploy.
        editable: createSchemaFileWriter(db, schemaFiles(config)).refuse(type) === undefined,
        pages: await repo.contentCount(type.key),
      },
    }
  }

  /** `PUT seo/type`: a type's `[seo]` values, saved as the type is. */
  const saveType = async (request: Request, principal: Principal): Promise<Response> => {
    if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
    const body = (await request.json().catch(() => undefined)) as
      | { contentType?: unknown; seo?: unknown }
      | undefined
    if (typeof body?.contentType !== 'string' || typeof body.seo !== 'object' || !body.seo)
      return Response.json({ message: 'Say which type, and its values.' }, { status: 400 })
    const scope = typesHere()
    const repo = new ContentTypeRepository(db, scope)
    const type = await repo.byAlias(body.contentType)
    if (!type) return Response.json({ message: 'That type could not be found.' }, { status: 404 })
    const files = schemaFiles(config)
    if (createSchemaFileWriter(db, files).refuse(type))
      return Response.json(
        {
          message: `Every ${type.name} page's values are kept with this site's files, so they change with a deploy rather than here.`,
        },
        { status: 409 },
      )
    const seo: SeoMapping = {}
    for (const field of SEO_MAPPING_FIELDS) {
      const value = (body.seo as Record<string, unknown>)[field]
      if (typeof value === 'string' && value.trim()) seo[field] = value.trim()
    }
    const set = await exportSchemaSet(db, '0', scope)
    const schemaType = set.contentTypes.find((t) => t.alias === type.alias)
    const problems = schemaType ? seoMappingProblems(set, { ...schemaType, seo }) : []
    if (problems.length > 0)
      return Response.json(
        { message: problems.map((p) => p.message).join('; '), problems },
        { status: 400 },
      )
    const mapping = Object.keys(seo).length > 0 ? seo : null
    const saved = await createContentTypePort(db, files, scope).update(
      type.key,
      { ...type, seo: mapping },
      principal,
    )
    if (!saved.ok) return Response.json({ message: saved.reason }, { status: saved.status ?? 500 })
    typesMemo = undefined
    return Response.json({ seo: mapping ?? {}, pages: await repo.contentCount(type.key) })
  }

  const preview = async (request: Request, principal: Principal): Promise<Response> => {
    const url = new URL(request.url)
    const key = url.searchParams.get('document') ?? ''
    if (!UUID.test(key)) return Response.json({ message: 'Choose a page.' }, { status: 400 })
    const draft = await options.draft(key, url.searchParams.get('culture') || null, principal)
    if (!draft) return Response.json({ message: 'That page could not be found.' }, { status: 404 })
    const origin = publicOrigin(request, config)
    const snapshot = await cache.snapshot()
    const context = {
      origin,
      alternates: urlsIn(snapshot, key),
      site: await siteDefaults(draft.culture),
    }
    const meta = await effectiveMeta(draft.content, context)
    // Said only when what search engines see now is not this: unpublished, or changed since.
    const live = draft.live ? await effectiveMeta(draft.live, context) : undefined
    const differs = !draft.published
      ? 'unpublished'
      : live && JSON.stringify(live) !== JSON.stringify(meta)
        ? 'changed'
        : null
    return Response.json({
      hasSeoFields: await composesSeoFields(draft.contentTypeAlias),
      mapping: await mappingFor(draft.contentTypeAlias, principal),
      published: draft.published,
      differs,
      culture: draft.culture,
      meta,
      snippet: {
        name: draft.content.name,
        title: meta.fullTitle,
        url: meta.canonical.value ?? '',
        description: meta.description.value ?? '',
      },
    })
  }

  const routes = routeTable<SeoCall>([
    read('preview', ({ request, principal }) => preview(request, principal)),
    // A page type's SEO fields are part of its definition.
    write('PUT', 'type', 'content', ({ request, principal }) => saveType(request, principal)),
    // The sitemap, indexing and robots.txt stay with each site, so a locked one still takes them.
    any('settings', 'allowed', async ({ request, principal }) => {
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      if (request.method !== 'GET' && request.method !== 'PUT')
        return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, PUT' } })
      return inSettingsPlace(
        options.settingsScope,
        request,
        principal as unknown as Parameters<SettingsScope>[1],
        async () =>
          request.method === 'GET'
            ? Response.json(await settings())
            : saveSettings(request, principal),
      )
    }),
  ])

  const handle: SeoHost['handle'] = (request, subpath, principal) =>
    routes.handle(request, subpath, { request, principal }, options.gate)

  return {
    settings,
    changed: () => {
      memo = undefined
      typesMemo = undefined
    },
    siteDefaults,
    sitemap,
    robots,
    notFound,
    details,
    sitemapItems,
    handle,
    routes,
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
