/**
 * Umbraco's Delivery API v2 over the published cache: content and media
 * items, paths and queries, with its access, culture and Start-Item rules.
 * Every answer is read from memory, so it scales with the nodes that render.
 * docs/delivery-api.md.
 */
import {
  branchAccess,
  type CollectionReference,
  type CollectionWithProducts,
  FILE_CONTENT_TYPE_ALIAS,
  isFileTreeAlias,
  type MediaMember,
  type MediaRule,
  type Product,
  type ProductReference,
  publishedRange,
  type SiteSearchCount,
  SiteSearchRefused,
  SiteSearchUnavailable,
  tagPairs,
} from '@crombolo/core'
import type {
  PublishedCache,
  PublishedContent,
  PublishedMedia,
  SearchableText,
} from '@crombolo/render'
import {
  type Cacheable,
  type CacheSettings,
  cacheable,
  excerpt,
  excerptHtml,
  isRightToLeft,
  lifetimeFor,
  type MenuItem,
  notModified,
  PRIVATE_NO_STORE,
  publishedEtag,
  RememberedAnswers,
  rememberedHeaders,
  resolveCacheSettings,
  shortest,
  unchanged,
  validatorFor,
} from '@crombolo/render'
import { corsPolicy, isPreflight, mayPost, preflightResponse, withCors } from './cors.ts'
import {
  ALL_FIELDS,
  type ExpansionNode,
  ExpansionSyntaxError,
  parseExpansion,
} from './expansion.ts'
import type { NamedForm } from './forms.ts'
import {
  type ApiRoute,
  apiContentResponse,
  apiMediaResponse,
  type OutputContext,
} from './output.ts'
import { accessTo, type DeliveryMember, mediaAccessTo, type ProtectionRule } from './protection.ts'
import {
  compareBy,
  parseContentFilters,
  parseContentSelector,
  parseContentSorts,
  parseMediaQuery,
  passesFilters,
  QUERY_ERRORS,
  type QueryError,
  type Sort,
} from './query.ts'
import {
  type DeliveryApiSettings,
  isAllowedContentType,
  memberAuthorizationEnabled,
} from './settings.ts'

export interface DeliveryApiPorts {
  settings: DeliveryApiSettings
  cache: PublishedCache
  /** Where the API answers: `/umbraco/delivery/api`, as in Umbraco. */
  prefix: string
  /** Every protected node and who may see it; read once a request, and only when needed. */
  protection(): Promise<ProtectionRule[]>
  /** The member an access token names; undefined for none, or one not valid now. */
  member(token: string): Promise<DeliveryMember | undefined>
  /** Every media rule (story 196): few, one per folder given permissions, read once a request. */
  mediaRules?(): Promise<MediaRule[]>
  /**
   * The media library a page at a time, from the database (story 197); the
   * media endpoints answer nothing without it.
   */
  media?: DeliveryMediaPort
  /**
   * Drafts for a `Preview: true` request (story 053): given whether it carries
   * the API key, the draft cache and, for a preview token, which pages its
   * editor may read; undefined when the request may not preview.
   */
  preview?(request: Request, keyed: boolean): Promise<PreviewAccess | undefined>
  /** How long answers may be kept (story 057); nothing is kept when absent. */
  caching?: CacheSettings
  /**
   * What every answer's ETag is made from when it is not the body (story
   * 258): the published content and the CMS, or undefined until it is known.
   */
  validatorBasis?(): string | undefined
  /**
   * A page's search and sharing details, worked out as `<SeoHead>` works them
   * out, for `seo=true` (story 055).
   */
  seo?(content: PublishedContent, request: Request): Promise<Record<string, unknown>>
  /**
   * A File's bytes, read from its body (story 450): its text, or its upload from
   * the site's file store. Undefined for a folder, or an upload that is gone.
   */
  fileBytes?(
    content: PublishedContent,
  ): Promise<{ bytes: Uint8Array<ArrayBuffer>; headers: Record<string, string> } | undefined>
  /** The sitemap's pages for a hostname; undefined when the site serves no sitemap (story 055). */
  sitemap?(request: Request, host: string): Promise<unknown[] | undefined>
  /**
   * Forms as data, as one request in one culture is given them.
   */
  forms?: {
    /** One by key or alias, as `v2/forms/{key}` answers it (story 748). */
    named(
      keyOrAlias: string,
      culture: string | null,
      request: Request,
    ): Promise<NamedForm | undefined>
    /**
     * An app's post of a form, checked and run by the site (story 748). The cookies that came
     * with it are the port's to leave out.
     */
    post(keyOrAlias: string, request: Request): Promise<Response>
  }
  /**
   * The shop, for a product or collection property named in `expand` (story 567):
   * what its references name, in a culture's market. Absent, it stays references.
   */
  commerce?: {
    products(refs: readonly ProductReference[], culture: string | null): Promise<Product[]>
    collection(
      ref: CollectionReference,
      culture: string | null,
    ): Promise<CollectionWithProducts | null>
    /**
     * Story 571: `v2/commerce/listing?collection=<handle>` and `v2/commerce/search?q=`,
     * filtered, sorted and paged by the request's parameters; null for no such collection.
     */
    listing?(
      kind: 'collection' | 'search',
      params: URLSearchParams,
      culture: string | null,
    ): Promise<unknown | null>
    /**
     * Story 576: `v2/commerce/cart`, a cart by its id for a front end built apart, which
     * keeps the id itself. Null where the shop has forgotten the cart; a throw is the
     * shop not answering.
     */
    cart?: DeliveryCartPort
  }
  /**
   * The analytics a front end built apart places (story 626), for the website of a top-level page
   * or, when none is named, the one the site counts with; undefined where nothing counts.
   */
  analytics?(website: string | undefined, request: Request): DeliveryAnalytics | undefined
  /** The page the site shows for an address nothing answers, if it has one (story 054). */
  notFound?(
    host: string,
    path: string,
  ): Promise<{ key: string; culture: string | null } | undefined>
  /** The member sign-in endpoints under `v1/security/member/`, when built. */
  security?(request: Request, action: string): Promise<Response | undefined>
  /**
   * Site search over published pages (story 140), behind `v2/search`: a
   * Crombolo addition, which Umbraco's Delivery API has no equivalent of.
   */
  search?(
    term: string,
    options: {
      culture: string
      types: readonly string[]
      tags?: Record<string, string[]>
      published?: { from?: string; before?: string }
      counts?: readonly string[]
      skip: number
      take: number
      access: { denied: readonly number[]; allowed: readonly number[] }
      /** Asked by a preview, which is no visitor. */
      preview: boolean
    },
  ): Promise<{
    total: number
    items: Array<{
      key: string
      score: number
      text: SearchableText
      matched?: readonly string[]
    }>
    counts?: Record<string, SiteSearchCount[]>
  }>
}

/** What `v2/analytics` answers (story 626): only what every visitor's browser is given. */
export interface DeliveryAnalytics {
  tool: string
  name: string
  id: string | null
  /** The script's absolute address, on the CMS. */
  script: string
  consent: 'banner' | 'always'
}

/** `v2/analytics` where nothing counts visits, and in a preview. */
export const NO_ANALYTICS = { tool: null, name: null, id: null, script: null, consent: null }

/** The purge tag every analytics answer carries. */
export const ANALYTICS_TAG = 'crombolo-analytics'

/** What `v2/commerce/cart` asks of the shop (story 576), in the request's culture. */
export interface DeliveryCartPort {
  read(id: string, culture: string | null): Promise<unknown | null>
  add(
    id: string | undefined,
    lines: ReadonlyArray<{ variantId: string; quantity: number }>,
    culture: string | null,
  ): Promise<unknown>
  update(
    id: string,
    lines: ReadonlyArray<{ id: string; quantity: number }>,
    culture: string | null,
  ): Promise<unknown | null>
  remove(id: string, lineIds: readonly string[], culture: string | null): Promise<unknown | null>
  discount(id: string, codes: readonly string[], culture: string | null): Promise<unknown | null>
}

/** The shop not answering, as `v2/commerce/cart` says it. */
export const CART_SHOP_NOT_ANSWERING = 'The shop is not answering. Try again in a moment.'

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 1000
const isCount = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 999

/** A posted cart change, checked; undefined for one that is not. */
function cartChange(
  action: string,
  body: unknown,
):
  | { action: 'add'; id?: string; lines: Array<{ variantId: string; quantity: number }> }
  | { action: 'update'; id: string; lines: Array<{ id: string; quantity: number }> }
  | { action: 'remove'; id: string; lineIds: string[] }
  | { action: 'discount'; id: string; codes: string[] }
  | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const b = body as Record<string, unknown>
  const list = (v: unknown) => (Array.isArray(v) && v.length > 0 && v.length <= 100 ? v : undefined)
  const id = b.id === undefined || b.id === null ? undefined : isText(b.id) ? b.id : null
  if (id === null) return undefined
  if (action === 'add') {
    const lines = list(b.lines)?.map((l) => l as Record<string, unknown>)
    if (
      !lines?.every(
        (l) => isText(l?.variantId) && isCount(l.quantity ?? 1) && (l.quantity ?? 1) !== 0,
      )
    )
      return undefined
    return {
      action,
      ...(id ? { id } : {}),
      lines: lines.map((l) => ({
        variantId: l.variantId as string,
        quantity: (l.quantity as number) ?? 1,
      })),
    }
  }
  if (!id) return undefined
  if (action === 'update') {
    const lines = list(b.lines)?.map((l) => l as Record<string, unknown>)
    if (!lines?.every((l) => isText(l?.id) && isCount(l.quantity))) return undefined
    return {
      action,
      id,
      lines: lines.map((l) => ({ id: l.id as string, quantity: l.quantity as number })),
    }
  }
  if (action === 'remove') {
    const lineIds = list(b.lineIds)
    return lineIds?.every(isText) ? { action, id, lineIds } : undefined
  }
  if (action === 'discount') {
    const codes = Array.isArray(b.codes) && b.codes.length <= 20 ? b.codes : undefined
    return codes?.every(isText) ? { action, id, codes } : undefined
  }
  return undefined
}

/** The media tree as the media endpoints read it: by key, by path, and a page of children. */
export interface DeliveryMediaPort {
  /**
   * The site's languages, the default first, where some media varies by language (story 581);
   * undefined where none does, whose answers are the same in every language.
   */
  languages?(): Promise<readonly string[] | undefined>
  /**
   * Items by key, in the order asked, as they are in a language (null: the default); one gone,
   * in the recycle bin or left out of the language is left out.
   */
  byKeys(keys: readonly string[], culture: string | null): Promise<PublishedMedia[]>
  /** The item at a path of names below the top level, matched in any case. */
  byPath(path: string, culture: string | null): Promise<PublishedMedia | undefined>
  /**
   * A page of a parent's children: those passing every filter and readable by
   * `member`, in `sort` order and then Umbraco's (sort order, then id), with
   * how many there are in all.
   */
  children(
    parent: PublishedMedia | 'root',
    query: {
      filters: ReadonlyArray<{ kind: 'mediaType' | 'name'; value: string }>
      sort: Sort | undefined
      skip: number
      take: number
      readable: { rules: ReadonlyMap<number, MediaRule>; member: MediaMember | undefined }
      culture: string | null
    },
  ): Promise<{ total: number; items: PublishedMedia[] }>
  /** Each item's path of lowercased names, `/folder/item/`, by id. */
  paths(items: readonly PublishedMedia[], culture: string | null): Promise<Map<number, string>>
}

export interface PreviewAccess {
  /** Every page as last saved. */
  cache: PublishedCache
  /** For an editor's preview token: whether a page, by its ancestors' keys then its own, may be read. */
  mayRead?(chain: readonly string[]): boolean
}

export interface DeliveryApi {
  handle(request: Request): Promise<Response | undefined>
  /** Configured cross-origin settings that were ignored, said once at boot. */
  problems: string[]
}

/**
 * The methods a cross-origin caller may send to a path, or none for a path a
 * browser reaches by navigating (sign-in and sign-out) or that is not the API's. Pure.
 */
export function corsMethodsFor(rest: string): string | undefined {
  if (/^v2\/forms\/[^/]+\/?$/.test(rest)) return 'GET, HEAD, POST'
  if (
    /^v2\/(content|media|search|route|sitemap|forms|menus|dictionary|settings|analytics|commerce)(\/.*)?$/.test(
      rest,
    )
  )
    return /^v2\/commerce\/cart\/(add|update|remove|discount)\/?$/.test(rest) ? 'POST' : 'GET, HEAD'
  const security = /^v1\/security\/member\/([^/]+)\/?$/.exec(rest)?.[1]
  if (security === 'token' || security === 'revoke') return 'POST'
  if (security === 'userinfo') return 'GET, POST'
  return undefined
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROOT_KEY = '00000000-0000-0000-0000-000000000000'
const PREVIEW_PATH = /^preview-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
/** The purge tag every dictionary answer carries: any change to it changes them all. */
export const DICTIONARY_TAG = 'crombolo-dictionary'
const CONTENT_VARY = 'Accept-Language, Accept-Segment, Preview, Start-Item'

/** 401, 403 and 404 carry no body in Umbraco's Delivery API. */
const bare = (status: number) => new Response(null, { status })

const problem = (error: QueryError) =>
  Response.json(
    {
      type: 'Error',
      title: QUERY_ERRORS[error].title,
      status: 400,
      detail: QUERY_ERRORS[error].detail,
    },
    { status: 400, headers: { 'content-type': 'application/problem+json' } },
  )

const searchProblem = (detail: string) =>
  Response.json(
    { type: 'Error', title: 'Invalid search', status: 400, detail },
    { status: 400, headers: { 'content-type': 'application/problem+json' } },
  )

const searchUnavailable = () =>
  Response.json(
    {
      type: 'Error',
      title: 'Search unavailable',
      status: 503,
      detail: 'Search is not answering now. Try again shortly.',
    },
    {
      status: 503,
      headers: {
        'content-type': 'application/problem+json',
        'retry-after': '30',
        'cache-control': 'no-store',
      },
    },
  )

const invalid = (field: string, value: string) =>
  Response.json(
    {
      type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
      title: 'One or more validation errors occurred.',
      status: 400,
      errors: { [field]: [`The value '${value}' is not valid.`] },
    },
    { status: 400, headers: { 'content-type': 'application/problem+json' } },
  )

/**
 * Whether an answer depends on who asked: a member's token, or an API that is
 * not public, whose answers are for the key's holder. Pure.
 */
export function personal(request: Request, isPublic: boolean, membersSignIn: boolean): boolean {
  return !isPublic || (membersSignIn && bearerToken(request) !== undefined)
}

/** Every page, element and media key in an answer, for purge tags. Pure. */
export function keysIn(body: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(body)) for (const item of body) keysIn(item, into)
  else if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>
    if (
      typeof record.id === 'string' &&
      (typeof record.contentType === 'string' || typeof record.mediaType === 'string')
    )
      into.add(record.id)
    for (const value of Object.values(record))
      if (value && typeof value === 'object') keysIn(value, into)
  }
  return into
}

/** The caller's key, compared exactly; a site without one has none to match. Pure. */
export const hasValidApiKey = (settings: DeliveryApiSettings, request: Request): boolean =>
  settings.apiKey !== undefined && request.headers.get('api-key') === settings.apiKey

export const isPreview = (request: Request): boolean =>
  request.headers.get('preview')?.toLowerCase() === 'true'

/** Umbraco's `ApiAccessService`. Pure. */
export function contentAccess(settings: DeliveryApiSettings, request: Request): boolean {
  if (!settings.enabled) return false
  if (isPreview(request)) return hasValidApiKey(settings, request)
  return settings.publicAccess || hasValidApiKey(settings, request)
}

export function mediaAccess(settings: DeliveryApiSettings, request: Request): boolean {
  return (
    settings.enabled &&
    settings.media.enabled &&
    ((settings.publicAccess && settings.media.publicAccess) || hasValidApiKey(settings, request))
  )
}

/** `Accept-Language` only when it is one plain culture name; otherwise none. Pure. */
export function requestedCulture(header: string | null): string | undefined {
  const value = header?.trim()
  return value && /^[\w-]*$/.test(value) ? value : undefined
}

/**
 * The site's language an `Accept-Language` asks for: by weight, in any case, and `de` for
 * `de-DE`. Null is the default: for `*`, no header, one naming no language, or several the site
 * has none of. One the site lacks is answered as asked, where nothing is named in it. Pure.
 */
export function negotiatedCulture(
  header: string | null,
  languages: readonly string[],
): string | null {
  const ranges = (header ?? '')
    .split(',')
    .flatMap((part) => {
      const [range = '', ...parameters] = part.split(';').map((each) => each.trim())
      const weight = parameters.find((each) => /^q=/i.test(each))?.slice(2)
      const q = weight === undefined ? 1 : Number(weight)
      return /^(\*|[a-z]{1,8}(-[a-z0-9]{1,8})*)$/i.test(range) && q > 0 ? [{ range, q }] : []
    })
    .sort((a, b) => b.q - a.q)
  for (const { range } of ranges) {
    if (range === '*') return null
    const parts = range.toLowerCase().split('-')
    for (let length = parts.length; length > 0; length -= 1) {
      const wanted = parts.slice(0, length).join('-')
      const found =
        languages.find((iso) => iso.toLowerCase() === wanted) ??
        languages.find((iso) => iso.toLowerCase().startsWith(`${wanted}-`))
      if (found) return found
    }
  }
  return ranges.length === 1 ? (ranges[0]?.range ?? null) : null
}

/** The bearer token from the `Authorization` header only — never the query string. Pure. */
export function bearerToken(request: Request): string | undefined {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')
  return match?.[1]?.trim() || undefined
}

const intParam = (url: URL, name: string, fallback: number): number | Response => {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return fallback
  const value = Number(raw)
  return Number.isInteger(value) && value >= 0 ? value : invalid(name, raw)
}

const expansionOf = (url: URL): { expand: ExpansionNode; include: ExpansionNode } | Response => {
  try {
    const fields = url.searchParams.get('fields')
    return {
      expand: parseExpansion(url.searchParams.get('expand') ?? ''),
      include: fields ? parseExpansion(fields) : ALL_FIELDS,
    }
  } catch (error) {
    if (!(error instanceof ExpansionSyntaxError)) throw error
    return Response.json(
      { type: 'Error', title: 'Invalid expansion', status: 400, detail: error.message },
      { status: 400, headers: { 'content-type': 'application/problem+json' } },
    )
  }
}

export function createDeliveryApi(ports: DeliveryApiPorts): DeliveryApi {
  const { settings, cache } = ports
  const prefix = ports.prefix.replace(/\/$/, '')
  const caching = ports.caching ?? resolveCacheSettings()

  /** Answers whose ETag is their body, not what was published. */
  const unpublished = new WeakSet<Response>()
  /** What each public answer holds, so its lifetime and tags are those of its pages and media. */
  const holds = new WeakMap<Response, { items: Cacheable[]; tags: string[] }>()
  const holding = (
    response: Response,
    items: Cacheable[],
    tags: string[] = [],
    drawn?: { formDrawn(): boolean },
  ) => {
    if (drawn?.formDrawn()) response.headers.set('cache-control', 'no-store')
    holds.set(response, { items, tags })
    return response
  }
  const page = (content: PublishedContent): Cacheable => ({
    typeAlias: content.contentType.alias,
    value: (alias) => content.value(alias),
  })
  const mediaItem = (media: PublishedMedia): Cacheable => ({
    typeAlias: media.mediaType.alias,
    value: (alias) => media.value(alias),
  })

  // Story 258: an answer's ETag from what was published, and the last one each address was given.
  const published =
    caching.validator === 'published' || [...caching.validators.values()].includes('published')
  const remembered = new RememberedAnswers()
  const started = new WeakMap<Request, { basis: string; guard: string }>()
  const addressOf = (request: Request) => {
    const url = new URL(request.url)
    const varied = CONTENT_VARY.split(', ').map((name) => request.headers.get(name) ?? '')
    return [url.pathname, url.search, ...varied].join('\u0000')
  }
  /** Who may see what: a check is answered only while it is as it was. */
  const accessGuard = async () =>
    Bun.hash(
      JSON.stringify([
        (await ports.protection()).map((rule) => JSON.stringify(rule)).sort(),
        ((await ports.mediaRules?.()) ?? []).map((rule) => JSON.stringify(rule)).sort(),
      ]),
    ).toString(36)

  /** Records what an answer is made from, before it is made; a `304` when that has not changed. */
  async function begin(request: Request): Promise<Response | undefined> {
    if (!published || (request.method !== 'GET' && request.method !== 'HEAD')) return undefined
    if (isPreview(request) || personal(request, true, memberAuthorizationEnabled(settings)))
      return undefined
    const basis = ports.validatorBasis?.()
    if (!basis) return undefined
    const answer = request.headers.has('if-none-match')
      ? remembered.get(addressOf(request))
      : undefined
    const guard = await accessGuard()
    if (
      answer &&
      notModified(request, answer.etag) &&
      answer.etag === publishedEtag([basis, addressOf(request)]) &&
      answer.guard === guard
    )
      return unchanged(answer.headers)
    started.set(request, { basis, guard })
    return undefined
  }

  /**
   * A public answer's lifetime, ETag and tags; a `304` when the caller holds it.
   * Anything that depends on who asks is never kept.
   */
  async function finish(request: Request, response: Response, personal: boolean) {
    if (personal) {
      response.headers.set('cache-control', PRIVATE_NO_STORE)
      return response
    }
    const held = holds.get(response)
    if (!held || response.status !== 200) return response
    const body = await response.text()
    const lifetime =
      response.headers.get('cache-control') === 'no-store'
        ? 'none'
        : shortest(
            held.items.map((item) => lifetimeFor(caching, item)),
            caching.site,
          )
    const tags = caching.tagHeader ? [...held.tags, ...keysIn(JSON.parse(body))] : undefined
    const start = started.get(request)
    // An answer holding a form carries a token signed for now, so its body is its validator.
    const etag =
      start &&
      !unpublished.has(response) &&
      response.headers.get('cache-control') !== 'no-store' &&
      validatorFor(
        caching,
        held.items.map((item) => item.typeAlias),
      ) === 'published'
        ? publishedEtag([start.basis, addressOf(request)])
        : undefined
    const answer = cacheable(request, response, body, {
      lifetime,
      tags,
      tagHeader: caching.tagHeader,
      etag,
      checkFloor: caching.checkFloor,
    })
    if (start && etag)
      remembered.set(addressOf(request), {
        etag,
        headers: rememberedHeaders(answer.headers, caching.tagHeader),
        guard: start.guard,
      })
    return answer
  }

  /** The member a request's token names, when member sign-in is on. */
  async function memberOf(request: Request): Promise<DeliveryMember | undefined> {
    const token = bearerToken(request)
    return token && memberAuthorizationEnabled(settings) ? ports.member(token) : undefined
  }

  const loadMediaRules = async () =>
    new Map(((await ports.mediaRules?.()) ?? []).map((rule) => [rule.nodeId, rule]))

  /**
   * Everything a content request decides once: culture, member, rules, routes.
   * A preview reads the draft cache, and an editor's sees only what they may read.
   */
  async function contentRequest(
    request: Request,
    preview?: PreviewAccess,
    /** A culture the address chose, which wins over `Accept-Language`. */
    chosen?: string | null,
  ) {
    const source = preview?.cache ?? cache
    const asked =
      chosen !== undefined && chosen !== null
        ? chosen
        : requestedCulture(request.headers.get('accept-language'))
    const culture = asked ?? (await source.defaultCulture())
    const known = asked === undefined || (await source.hasCulture(asked))
    const nav = await source.navigation(culture)
    const hide = await source.hidesTopLevel()
    const roots = nav.root()
    const rtl = isRightToLeft(culture)

    const member = await memberOf(request)
    const loadedRules = new Map((await ports.protection()).map((rule) => [rule.nodeId, rule]))
    const mediaRules = await loadMediaRules()

    const routeIn = async (inCulture: string | null) => {
      const view = await source.navigation(inCulture)
      // A File or Folder at the root is never the home page (story 450).
      const isFile = (c: PublishedContent) => isFileTreeAlias(c.contentType.alias)
      const first = view.root().find((c) => !isFile(c))
      const cultureRtl = isRightToLeft(inCulture)
      return (content: PublishedContent): ApiRoute | undefined => {
        const here = view.byKey(content.key)
        if (!here) return undefined
        const ancestors = view.ancestors(here)
        const root = ancestors[ancestors.length - 1] ?? here
        let path: string
        // A site's settings page has no address (story 058): `#`, as its URL is.
        if (view.isSettings?.(here)) path = '#'
        else if (ancestors.length === 0)
          path =
            isFile(here) || (hide && first && here.id !== first.id) ? `/${here.urlSegment}` : '/'
        else {
          const kept = isFile(root) ? ancestors : ancestors.slice(0, -1)
          const below = [...kept.reverse(), here].map((c) => c.urlSegment)
          path = `/${(cultureRtl ? below.reverse() : below).join('/')}`
        }
        return { path, queryString: null, startItem: { id: root.key, path: root.urlSegment } }
      }
    }
    const route = await routeIn(culture)

    const chainOf = (content: PublishedContent) => [
      ...[...nav.ancestors(content)].reverse().map((c) => c.key),
      content.key,
    ]
    const readable = (content: PublishedContent) =>
      !preview?.mayRead || preview.mayRead(chainOf(content))

    // A form carries a token signed for when it was drawn, so an answer holding one
    // is never kept: a stale draw time would let a bot past the timing guard.
    let formDrawn = false
    // Prices change without a publish: an answer holding the shop's is never kept.
    let shopRead = false
    const { forms } = ports

    const ctx: OutputContext = {
      siteForm: async (keyOrAlias) => {
        const form = await forms?.named(keyOrAlias, culture, request)
        return (
          form && {
            reference: form.reference,
            whole: () => {
              formDrawn = true
              return form.whole()
            },
          }
        )
      },
      route,
      content: (key) => nav.byKey(key),
      allowedType: (alias) => isAllowedContentType(settings, alias),
      // A page the previewing editor may not read keeps its route in a picker, never its properties.
      access: (content) =>
        readable(content) ? accessTo(content.path, loadedRules, member) : 'forbidden',
      mediaAccess: (media) => mediaAccessTo(media, mediaRules, member),
      media: async (keys) => (ports.media ? ports.media.byKeys(keys, culture ?? null) : []),
      commerce: ports.commerce
        ? {
            products: (refs) => {
              shopRead = true
              return ports.commerce?.products(refs, culture ?? null) ?? Promise.resolve([])
            },
            collection: (ref) => {
              shopRead = true
              return ports.commerce?.collection(ref, culture ?? null) ?? Promise.resolve(null)
            },
          }
        : undefined,
      fileUrl: (path) => `${prefix}/v2/file?path=${encodeURIComponent(path)}`,
    }

    /** Below a node by URL segments, exactly as stored. */
    const walk = (
      from: readonly PublishedContent[],
      segments: readonly string[],
    ): PublishedContent | undefined => {
      let level = from
      let found: PublishedContent | undefined
      for (const segment of segments) {
        found = level.find((c) => c.urlSegment === segment)
        if (!found) return undefined
        level = nav.children(found)
      }
      return found
    }

    /** `Start-Item`: a root's key, or a root's segment in any case. */
    const startItemHeader = request.headers.get('start-item')?.replace(/^\/+|\/+$/g, '')
    const startItem = startItemHeader
      ? roots.find((r) =>
          GUID.test(startItemHeader)
            ? r.key === startItemHeader.toLowerCase()
            : r.urlSegment.toLowerCase() === startItemHeader.toLowerCase(),
        )
      : undefined
    const badStartItem = Boolean(startItemHeader) && !startItem

    const byPath = (raw: string): PublishedContent | undefined => {
      const decoded = raw.includes('%2F') || raw.includes('%2f') ? decodeURIComponent(raw) : raw
      let segments = decoded.split('/').filter(Boolean)
      if (rtl) segments = [...segments].reverse()
      if (startItem)
        return segments.length === 0 ? startItem : walk(nav.children(startItem), segments)
      if (segments.length === 0) return roots[0]
      if (!hide) return walk(roots, segments)
      if (segments.length === 1) {
        const root = roots.find((r) => r.urlSegment === segments[0])
        if (root) return root
      }
      for (const root of roots) {
        const found = walk(nav.children(root), segments)
        if (found) return found
      }
      return undefined
    }

    const servable = (content: PublishedContent | undefined) =>
      content &&
      known &&
      isAllowedContentType(settings, content.contentType.alias) &&
      readable(content) &&
      route(content)
        ? content
        : undefined

    const respond = async (content: PublishedContent, url: URL) => {
      const expansion = expansionOf(url)
      if (expansion instanceof Response) return expansion
      const routes = new Map<string, (c: PublishedContent) => ApiRoute | undefined>()
      for (const c of content.cultures) routes.set(c, await routeIn(c))
      const body = await apiContentResponse(
        content,
        ctx,
        (c) => routes.get(c)?.(content),
        expansion.expand,
        expansion.include,
      )
      // Asked for, so answers that do not want them stay the size Umbraco's are.
      if (body && ports.seo && url.searchParams.get('seo') === 'true')
        return { ...body, seo: await ports.seo(content, request) }
      return body
    }

    return {
      source,
      formDrawn: () => formDrawn || shopRead,
      culture,
      known,
      nav,
      roots,
      member,
      rules: [...loadedRules.values()],
      ctx,
      byPath,
      startItem,
      badStartItem,
      servable,
      respond,
    }
  }

  type ContentRequest = Awaited<ReturnType<typeof contentRequest>>

  const json = (body: unknown) => Response.json(body, { headers: { vary: CONTENT_VARY } })

  async function contentItem(r: ContentRequest, content: PublishedContent | undefined, url: URL) {
    const found = r.servable(content)
    if (!found) return bare(404)
    const access = r.ctx.access(found)
    if (access !== 'allowed') return bare(access === 'forbidden' ? 403 : 401)
    const body = await r.respond(found, url)
    if (body instanceof Response) return body
    return body ? holding(json(body), [page(found)], [], r) : bare(404)
  }

  async function contentItems(r: ContentRequest, url: URL) {
    const ids = [...new Set(url.searchParams.getAll('id').map((id) => id.toLowerCase()))]
    for (const id of ids) if (!GUID.test(id)) return invalid('id', id)
    const found = ids.flatMap((id) => {
      const content = r.servable(r.nav.byKey(id))
      return content ? [content] : []
    })
    for (const content of found) {
      const access = r.ctx.access(content)
      if (access !== 'allowed') return bare(access === 'forbidden' ? 403 : 401)
    }
    const out = []
    for (const content of found) {
      const body = await r.respond(content, url)
      if (body instanceof Response) return body
      if (body) out.push(body)
    }
    return holding(json(out), found.map(page), [], r)
  }

  async function contentQuery(r: ContentRequest, url: URL) {
    const selector = parseContentSelector(url.searchParams.get('fetch'))
    if (typeof selector === 'string') return problem(selector)
    const filters = parseContentFilters(url.searchParams.getAll('filter'))
    if (typeof filters === 'string') return problem(filters)
    const sorts = parseContentSorts(url.searchParams.getAll('sort'))
    if (typeof sorts === 'string') return problem(sorts)
    const skip = intParam(url, 'skip', 0)
    if (skip instanceof Response) return skip
    const take = intParam(url, 'take', 10)
    if (take instanceof Response) return take

    const all = r.known ? await r.source.contentIn(r.culture) : []
    const resolveTarget = (target: string): PublishedContent | 'roots' | undefined => {
      if (!target) return undefined
      if (target === ROOT_KEY) return 'roots'
      if (GUID.test(target)) return r.nav.byKey(target)
      return r.byPath(target)
    }
    let candidates: PublishedContent[]
    if (selector.kind === 'all')
      candidates = r.startItem
        ? all.filter(
            (c) => c.id !== r.startItem?.id && c.path.split(',').includes(String(r.startItem?.id)),
          )
        : all
    else {
      const target = resolveTarget(selector.target)
      if (!target) candidates = []
      else if (selector.kind === 'children')
        candidates = target === 'roots' ? r.roots : r.nav.children(target)
      else if (target === 'roots') candidates = selector.kind === 'descendants' ? all : []
      else if (selector.kind === 'ancestors') candidates = [...r.nav.ancestors(target)].reverse()
      else
        candidates = all.filter(
          (c) => c.id !== target.id && c.path.split(',').includes(String(target.id)),
        )
    }

    // A members-only page is never listed for a caller who cannot open it,
    // whether or not member sign-in is on (Umbraco lists them when it is off).
    const visible = candidates.filter(
      (c) =>
        isAllowedContentType(settings, c.contentType.alias) &&
        r.ctx.access(c) === 'allowed' &&
        passesFilters(
          {
            contentType: c.contentType.alias,
            name: c.name,
            createDate: c.createDate,
            updateDate: c.updateDate,
          },
          filters,
        ),
    )
    const ordered =
      sorts.length > 0
        ? [...visible].sort(
            compareBy(sorts) as (a: PublishedContent, b: PublishedContent) => number,
          )
        : visible
    const items = []
    const shown = ordered.slice(skip, skip + take)
    for (const content of shown) {
      const body = await r.respond(content, url)
      if (body instanceof Response) return body
      if (body) items.push(body)
    }
    // A new page under the one fetched from changes this list, so it carries that page's tag.
    const from = selector.kind === 'all' ? undefined : resolveTarget(selector.target)
    return holding(
      json({ total: ordered.length, items }),
      shown.map(page),
      from && from !== 'roots' ? [from.key] : [],
      r,
    )
  }

  async function handleMedia(request: Request, url: URL, rest: string) {
    if (!mediaAccess(settings, request)) return bare(401)
    const languages = await ports.media?.languages?.()
    const culture = languages
      ? negotiatedCulture(request.headers.get('accept-language'), languages)
      : null
    const response = await mediaAnswer(request, url, rest, culture)
    if (languages) response?.headers.set('vary', 'Accept-Language')
    return response
  }

  async function mediaAnswer(request: Request, url: URL, rest: string, culture: string | null) {
    const library = ports.media
    // A protected item is left out of every list for a caller who cannot read it.
    const member = await memberOf(request)
    const rules = await loadMediaRules()
    const accessOf = (m: PublishedMedia) => mediaAccessTo(m, rules, member)
    const readable = (m: PublishedMedia) => accessOf(m) === 'allowed'
    const answer = async (items: readonly PublishedMedia[]) => {
      const paths = library ? await library.paths(items, culture) : new Map<number, string>()
      const out = []
      for (const m of items) out.push(await apiMediaResponse(m, paths.get(m.id) ?? '/'))
      return out
    }
    if (rest === 'items') {
      const ids = [...new Set(url.searchParams.getAll('id').map((id) => id.toLowerCase()))]
      for (const id of ids) if (!GUID.test(id)) return invalid('id', id)
      const found = (library ? await library.byKeys(ids, culture) : []).filter(readable)
      return holding(Response.json(await answer(found)), found.map(mediaItem))
    }
    if (rest.startsWith('item/')) {
      const target = rest.slice('item/'.length)
      const found = !library
        ? undefined
        : GUID.test(target)
          ? (await library.byKeys([target.toLowerCase()], culture))[0]
          : await library.byPath(decodeURIComponent(target), culture)
      if (!found) return bare(404)
      const access = accessOf(found)
      if (access !== 'allowed') return bare(access === 'unauthorized' ? 401 : 403)
      const [body] = await answer([found])
      return holding(Response.json(body), [mediaItem(found)])
    }
    if (rest !== '') return undefined
    const query = parseMediaQuery({
      fetch: url.searchParams.get('fetch'),
      filters: url.searchParams.getAll('filter'),
      sorts: url.searchParams.getAll('sort'),
    })
    if (typeof query === 'string') return problem(query)
    const skip = intParam(url, 'skip', 0)
    if (skip instanceof Response) return skip
    const take = intParam(url, 'take', 10)
    if (take instanceof Response) return take
    let parent: PublishedMedia | 'root' | undefined
    if (!library || query.parent === '') parent = undefined
    else if (/^\/+$/.test(query.parent)) parent = 'root'
    else if (GUID.test(query.parent))
      parent = (await library.byKeys([query.parent.toLowerCase()], culture))[0]
    else parent = await library.byPath(decodeURIComponent(query.parent), culture)
    // Paged by the database, readable items only, so `total` counts what this caller may see.
    const page =
      parent && library
        ? await library.children(parent, {
            filters: query.filters,
            sort: query.sort,
            skip,
            take,
            culture,
            readable: {
              rules,
              member:
                member?.approved && !member.lockedOut
                  ? { key: member.key, groups: member.groups }
                  : undefined,
            },
          })
        : { total: 0, items: [] }
    return holding(
      Response.json({ total: page.total, items: await answer(page.items) }),
      page.items.map(mediaItem),
    )
  }

  /**
   * `v2/search?term=&contentType=&tag=<property>=<value>&from=&to=&count=&skip=&take=`:
   * published pages matching every word, best first, as content items with `score` and an `excerpt` in HTML.
   * A members-only page is left out, and not counted, for a caller who cannot
   * open it.
   */
  /**
   * The page types a search asks for: those asked, less any the API does not serve, so that they
   * are not counted either (story 995). None named is every type; undefined, none it may have.
   */
  async function searchedTypes(r: ContentRequest, asked: string[]) {
    if (
      settings.allowedContentTypeAliases.length === 0 &&
      settings.disallowedContentTypeAliases.length === 0
    )
      return asked
    const published = (await r.source.contentIn(r.culture)).map((c) => c.contentType.alias)
    const served = [...new Set(asked.length > 0 ? asked : published)].filter((alias) =>
      isAllowedContentType(settings, alias),
    )
    return served.length > 0 ? served : undefined
  }

  async function contentSearch(r: ContentRequest, url: URL, preview: boolean) {
    if (!ports.search) return bare(404)
    const skip = intParam(url, 'skip', 0)
    if (skip instanceof Response) return skip
    const take = intParam(url, 'take', 10)
    if (take instanceof Response) return take
    const tagged = url.searchParams.getAll('tag').filter(Boolean)
    const tags = tagPairs(tagged)
    if (!tags) return searchProblem('Each tag must be <property>=<value>.')
    const { range, problem } = publishedRange(
      url.searchParams.get('from'),
      url.searchParams.get('to'),
    )
    if (problem) return searchProblem(`"${problem}" must be a date, such as 2026-10-01.`)
    const counts = url.searchParams.getAll('count').filter(Boolean)
    const term = url.searchParams.get('term')?.trim() ?? ''
    if (!term || !r.known) return json({ total: 0, items: [] })
    // A member who may not sign in now opens nothing a visitor could not.
    const member =
      r.member?.approved && !r.member.lockedOut
        ? { username: r.member.userName, groups: r.member.groups }
        : undefined
    const types = await searchedTypes(r, url.searchParams.getAll('contentType').filter(Boolean))
    if (!types) return json({ total: 0, items: [] })
    let hits: Awaited<ReturnType<NonNullable<typeof ports.search>>>
    try {
      hits = await ports.search(term, {
        culture: r.culture ?? '',
        types,
        ...(tagged.length > 0 ? { tags } : {}),
        ...(range ? { published: range } : {}),
        ...(counts.length > 0 ? { counts } : {}),
        skip,
        take: Math.min(take, 100),
        access: await r.source.reachable(branchAccess(r.rules, member), r.culture),
        preview,
      })
    } catch (error) {
      if (error instanceof SiteSearchRefused) return searchProblem(error.message)
      if (error instanceof SiteSearchUnavailable) return searchUnavailable()
      throw error
    }
    const items = []
    const shown: PublishedContent[] = []
    for (const hit of hits.items) {
      const content = r.servable(r.nav.byKey(hit.key))
      if (!content || r.ctx.access(content) !== 'allowed') continue
      const body = await r.respond(content, url)
      if (body instanceof Response) return body
      if (body) {
        shown.push(content)
        items.push({
          ...body,
          score: hit.score,
          excerpt: excerptHtml(excerpt(hit.text, hit.matched?.join(' ') ?? term)),
        })
      }
    }
    return holding(
      json({ total: hits.total, items, ...(hits.counts ? { counts: hits.counts } : {}) }),
      shown.map(page),
      [],
      r,
    )
  }

  const cors = corsPolicy(settings)
  const corsOn = cors.origins.size > 0 || cors.any

  return {
    problems: cors.problems,
    async handle(request) {
      const url = new URL(request.url)
      if (!url.pathname.startsWith(`${prefix}/`)) return undefined
      const rest = url.pathname.slice(prefix.length + 1)
      const methods = corsOn ? corsMethodsFor(rest) : undefined
      if (!methods) return route(request, url, rest)
      if (isPreflight(request)) return preflightResponse(cors, request, methods)
      const response = await route(request, url, rest)
      return response && withCors(cors, request, response)
    },
  }

  async function route(request: Request, url: URL, rest: string) {
    const security = /^v1\/security\/member\/(.+)$/.exec(rest)
    if (security) return ports.security?.(request, security[1] as string)

    const kept = await begin(request)
    if (kept) return kept

    if (/^v2\/search\/?$/.test(rest)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      if (!contentAccess(settings, request)) return bare(401)
      const response = await contentSearch(await contentRequest(request), url, isPreview(request))
      return finish(
        request,
        response,
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    const menuMatch = /^v2\/menus\/([^/]+)\/?$/.exec(rest)
    if (menuMatch) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const response = await menuAnswer(
        request,
        decodeURIComponent(menuMatch[1] as string),
        preview,
      )
      if (preview) {
        response.headers.set('cache-control', 'no-store')
        return response
      }
      return finish(
        request,
        response,
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    // Story 058: the dictionary as a map, and the site's settings page.
    const siteWide = /^v2\/(dictionary|settings)\/?$/.exec(rest)?.[1]
    if (siteWide) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const response =
        siteWide === 'dictionary'
          ? await dictionaryAnswer(request, url, preview)
          : await settingsAnswer(request, url, preview)
      if (preview) {
        response.headers.set('cache-control', 'no-store')
        return response
      }
      return finish(
        request,
        response,
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    // Story 626: the analytics a front end built apart places.
    if (/^v2\/analytics\/?$/.test(rest)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      if (!settings.enabled || !(settings.publicAccess || hasValidApiKey(settings, request)))
        return bare(401)
      if (isPreview(request))
        return Response.json(NO_ANALYTICS, { headers: { 'cache-control': 'no-store' } })
      return finish(
        request,
        await analyticsAnswer(request),
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    // Story 576: a cart for a front end built apart, by the id it keeps.
    const cartMatch = /^v2\/commerce\/cart(?:\/(add|update|remove|discount))?\/?$/.exec(rest)
    if (cartMatch) {
      const action = cartMatch[1]
      const reading = !action
      if (
        reading ? request.method !== 'GET' && request.method !== 'HEAD' : request.method !== 'POST'
      )
        return bare(405)
      // Story 738: a preview's cart is the app's as its pages are, by the key or a preview token.
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const carts = ports.commerce?.cart
      if (!carts) return bare(404)
      const culture = requestedCulture(request.headers.get('accept-language')) ?? null
      const answer = (status: number, body: unknown) =>
        Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
      try {
        if (reading) {
          const id = url.searchParams.get('id') ?? ''
          if (!isText(id)) return bare(400)
          const found = await carts.read(id, culture)
          return found ? answer(200, found) : bare(404)
        }
        const change = cartChange(action as string, await request.json().catch(() => undefined))
        if (!change) return bare(400)
        const cart =
          change.action === 'add'
            ? await carts.add(change.id, change.lines, culture)
            : change.action === 'update'
              ? await carts.update(change.id, change.lines, culture)
              : change.action === 'remove'
                ? await carts.remove(change.id, change.lineIds, culture)
                : await carts.discount(change.id, change.codes, culture)
        return answer(200, { cart: cart ?? null })
      } catch {
        return answer(503, { message: CART_SHOP_NOT_ANSWERING })
      }
    }

    // Story 571: a collection's listing and a product search, for a front end built apart.
    const shopMatch = /^v2\/commerce\/(listing|search)\/?$/.exec(rest)?.[1]
    if (shopMatch) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      if (!contentAccess(settings, request)) return bare(401)
      const listing = ports.commerce?.listing
      if (!listing) return bare(404)
      const culture = requestedCulture(request.headers.get('accept-language')) ?? null
      const answer = await listing(
        shopMatch === 'listing' ? 'collection' : 'search',
        url.searchParams,
        culture,
      )
      if (answer === null) return bare(404)
      return Response.json(answer, {
        headers: { vary: CONTENT_VARY, 'cache-control': 'no-store' },
      })
    }

    const formMatch = /^v2\/forms\/([^/]+)\/?$/.exec(rest)
    if (formMatch) {
      const posted = request.method === 'POST'
      if (!posted && request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      // A browser sends a plain form's post anywhere, and only hides the answer.
      if (posted && !mayPost(cors, request, url)) return bare(403)
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const key = decodeURIComponent(formMatch[1] as string)
      if (posted) return (await ports.forms?.post(key, request)) ?? bare(404)
      const asked = requestedCulture(request.headers.get('accept-language'))
      const culture =
        asked && (await cache.hasCulture(asked)) ? asked : await cache.defaultCulture()
      const form = await ports.forms?.named(key, culture, request)
      if (!form) return bare(404)
      // Drawn now, with a token for now: never kept, so the timing guard means what it says.
      return Response.json(await form.whole(), {
        headers: { vary: CONTENT_VARY, 'cache-control': 'no-store' },
      })
    }

    if (/^v2\/sitemap\/?$/.test(rest)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      if (!contentAccess(settings, request)) return bare(401)
      const items = await ports.sitemap?.(request, url.searchParams.get('host') || url.host)
      if (!items) return bare(404)
      return finish(
        request,
        holding(json({ total: items.length, items }), []),
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    // Story 450: a File's bytes, by its address.
    if (/^v2\/file\/?$/.test(rest)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const response = await fileAnswer(request, url, preview)
      if (preview) response.headers.set('cache-control', 'no-store')
      return response
    }

    if (/^v2\/route\/?$/.test(rest)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
      const preview = isPreview(request) ? await previewAccess(request) : undefined
      if (preview === null) return bare(401)
      if (!preview && !contentAccess(settings, request)) return bare(401)
      const response = await routeLookup(request, url, preview)
      if (preview) {
        response.headers.set('cache-control', 'no-store')
        return response
      }
      return finish(
        request,
        response,
        personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
      )
    }

    const match = /^v2\/(content|media)(?:\/(.*))?$/.exec(rest)
    if (!match) return undefined
    if (request.method !== 'GET' && request.method !== 'HEAD') return bare(405)
    const area = match[1]
    const tail = (match[2] ?? '').replace(/\/$/, '')

    if (area === 'media') {
      const response =
        (await handleMedia(request, url, tail === '' && match[2] === undefined ? '' : tail)) ??
        bare(404)
      return finish(
        request,
        response,
        personal(
          request,
          settings.publicAccess && settings.media.publicAccess,
          memberAuthorizationEnabled(settings),
        ),
      )
    }

    const preview = isPreview(request) ? await previewAccess(request) : undefined
    if (preview === null) return bare(401)
    if (!preview && !contentAccess(settings, request)) return bare(401)
    const response = await contentRoute(request, url, match[2], tail, preview)
    // A draft is never kept by a cache between here and the app.
    if (preview) {
      response.headers.set('cache-control', 'no-store')
      return response
    }
    return finish(
      request,
      response,
      personal(request, settings.publicAccess, memberAuthorizationEnabled(settings)),
    )
  }

  /**
   * `v2/route?path=&host=` (story 054): what the site would answer at an address
   * — the page, a redirect, or not found with the site's not-found page — so an
   * app's router behaves as the rendered site does. A Crombolo addition.
   */
  async function routeLookup(
    request: Request,
    url: URL,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const path = url.searchParams.get('path')
    if (!path) return invalid('path', '')
    const host = url.searchParams.get('host') || url.host
    const pathname = path.startsWith('/') ? path : `/${path}`
    const found = await (preview?.cache ?? cache).resolve(host, pathname)
    // A page that sends its visitors elsewhere (`umbracoRedirect`), as the site's 302 does.
    if (found?.redirect) return redirectAnswer(found.redirect, 302)
    if (found) {
      const r = await contentRequest(request, preview, found.culture)
      const content = r.servable(r.nav.byKey(found.content.key))
      if (content) {
        const access = r.ctx.access(content)
        if (access !== 'allowed') return bare(access === 'forbidden' ? 403 : 401)
        const item = await r.respond(content, url)
        if (item instanceof Response) return item
        if (item)
          return holding(
            json({ kind: 'page', culture: found.culture, item }),
            [page(content)],
            [],
            r,
          )
      }
    }
    // Only once no page answered, so a redirect never hides live content.
    const redirect = await cache.redirect(host, pathname)
    if (redirect) return redirectAnswer(redirect.location, redirect.statusCode)
    const missing = await ports.notFound?.(host, pathname)
    let item: Record<string, unknown> | null = null
    if (missing) {
      const r = await contentRequest(request, preview, missing.culture)
      const content = r.servable(r.nav.byKey(missing.key))
      const body =
        content && r.ctx.access(content) === 'allowed' ? await r.respond(content, url) : null
      if (body && !(body instanceof Response)) item = body
    }
    return Response.json(
      { kind: 'notFound', item },
      { status: 404, headers: { vary: CONTENT_VARY } },
    )
  }

  /**
   * `v2/file?path=&host=` (story 450): a File's bytes with their content type,
   * under the API key and Public Access as its item is. A Crombolo addition.
   */
  async function fileAnswer(
    request: Request,
    url: URL,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const path = url.searchParams.get('path')
    if (!path) return invalid('path', '')
    const host = url.searchParams.get('host') || url.host
    const pathname = path.startsWith('/') ? path : `/${path}`
    const found = await (preview?.cache ?? cache).resolve(host, pathname)
    if (!found || found.content.contentType.alias !== FILE_CONTENT_TYPE_ALIAS) return bare(404)
    const r = await contentRequest(request, preview, found.culture)
    const content = r.servable(r.nav.byKey(found.content.key))
    if (!content) return bare(404)
    const access = r.ctx.access(content)
    if (access !== 'allowed') return bare(access === 'forbidden' ? 403 : 401)
    const file = await ports.fileBytes?.(content)
    if (!file) return bare(404)
    const response = new Response(null, { headers: file.headers })
    if (preview || personal(request, settings.publicAccess, memberAuthorizationEnabled(settings))) {
      response.headers.set('cache-control', PRIVATE_NO_STORE)
      return new Response(file.bytes, { headers: response.headers })
    }
    return cacheable(request, response, file.bytes, {
      lifetime: lifetimeFor(caching, page(content)),
      tags: [content.key],
      tagHeader: caching.tagHeader,
    })
  }

  /**
   * `v2/analytics` (story 626): the tool counting for the `Start-Item`'s website, or the site's
   * when none is named. Its body is its validator: the setup changes without a publish.
   */
  async function analyticsAnswer(request: Request): Promise<Response> {
    const named = request.headers.get('start-item')?.replace(/^\/+|\/+$/g, '')
    let website: string | undefined
    if (named) {
      const roots = (await cache.navigation(await cache.defaultCulture())).root()
      const root = roots.find((r) =>
        GUID.test(named)
          ? r.key === named.toLowerCase()
          : r.urlSegment.toLowerCase() === named.toLowerCase(),
      )
      if (!root) return Response.json('The Start-Item could not be found', { status: 404 })
      website = root.key
    }
    const found = ports.analytics?.(website, request)
    const response = json(found ?? NO_ANALYTICS)
    unpublished.add(response)
    return holding(response, [], [ANALYTICS_TAG])
  }

  /**
   * `v2/dictionary` (story 058): every item in the request's culture, falling
   * back as `dictionary()` does, `''` where none does; `?keys=` narrows it.
   */
  async function dictionaryAnswer(
    request: Request,
    url: URL,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const r = await contentRequest(request, preview)
    if (!r.known) return bare(404)
    const keys = url.searchParams
      .get('keys')
      ?.split(',')
      .map((key) => key.trim())
      .filter(Boolean)
    const items = await r.source.dictionaryEntries(r.culture, keys)
    return holding(json(items), [], [DICTIONARY_TAG])
  }

  /**
   * `v2/settings` (story 058): the settings page under the request's root, its
   * `Start-Item`, else the root its host serves, else the first root.
   */
  async function settingsAnswer(
    request: Request,
    url: URL,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const r = await contentRequest(request, preview)
    if (r.badStartItem) return Response.json('The Start-Item could not be found', { status: 404 })
    const rootKey =
      r.startItem?.key ?? (await r.source.rootForHost(url.host)) ?? r.roots[0]?.key ?? null
    const found = r.known ? await r.source.settings(rootKey, r.culture) : undefined
    return contentItem(r, found, url)
  }

  /** A redirect as data. Never kept, as the site's are not: renaming back must not strand anyone. */
  /**
   * `v2/menus/{alias}` (story 141): a menu's items in the request's culture. A
   * page the caller may not open, or of a type the API does not serve, is left
   * out with the items below it, as a members-only page is from a query.
   */
  async function menuAnswer(
    request: Request,
    alias: string,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const r = await contentRequest(request, preview)
    const menu = r.known ? await r.source.menu(alias, r.culture) : undefined
    if (!menu) return bare(404)
    const pages: PublishedContent[] = []
    const shape = (items: readonly MenuItem[]): Record<string, unknown>[] =>
      items.flatMap((item) => {
        let route: ApiRoute | undefined
        if (item.kind === 'page') {
          const content = item.content ? r.nav.byKey(item.content.key) : undefined
          if (!content || !r.servable(content) || r.ctx.access(content) !== 'allowed') return []
          route = r.ctx.route(content)
          pages.push(content)
        }
        return [
          {
            label: item.label,
            kind: item.kind,
            id: item.key,
            url: item.kind === 'page' ? null : item.url,
            route: route ?? null,
            target: item.target,
            children: shape(item.children),
          },
        ]
      })
    const items = shape(menu.items)
    return holding(json({ alias: menu.alias, items }), pages.map(page), [
      menu.key,
      ...pages.map((p) => p.key),
    ])
  }

  function redirectAnswer(location: string, statusCode: number): Response {
    return Response.json(
      {
        kind: 'redirect',
        location,
        statusCode,
        permanent: statusCode === 301 || statusCode === 308,
      },
      { headers: { vary: CONTENT_VARY, 'cache-control': 'no-store' } },
    )
  }

  /** Drafts for a preview with the key or a preview token; null when it may not preview. */
  async function previewAccess(request: Request): Promise<PreviewAccess | null> {
    if (!settings.enabled) return null
    const keyed = hasValidApiKey(settings, request)
    const access = await ports.preview?.(request, keyed)
    if (access) return access
    // Without drafts to read, a keyed preview answers from what is published, as it always has.
    return keyed && !ports.preview ? { cache } : null
  }

  async function contentRoute(
    request: Request,
    url: URL,
    rest: string | undefined,
    tail: string,
    preview: PreviewAccess | undefined,
  ): Promise<Response> {
    const r = await contentRequest(request, preview)
    if (r.badStartItem) return Response.json('The Start-Item could not be found', { status: 404 })
    if (tail === '' && rest === undefined) return contentQuery(r, url)
    if (tail === 'items') return contentItems(r, url)
    if (rest?.startsWith('item')) {
      const target = rest.replace(/^item\/?/, '').replace(/\/$/, '')
      // Umbraco's address for a page in preview, whether or not it has a route.
      const previewKey = preview ? PREVIEW_PATH.exec(target)?.[1] : undefined
      if (previewKey) return contentItem(r, r.nav.byKey(previewKey.toLowerCase()), url)
      return contentItem(r, GUID.test(target) ? r.nav.byKey(target) : r.byPath(target), url)
    }
    return bare(404)
  }
}
