/**
 * Front-end rendering: resolve a URL to published content, find its template, and
 * execute it.
 *
 * A template is a .tsx module whose default export is a function of PageProps.
 * `export const layout = 'alias'` names the layout template, which is how Umbraco
 * declares it too — in the file, not the database.
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DrawnReport } from '@crombolo/common'
import {
  isOutcome,
  type Outcome,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  PRODUCT_TEMPLATE_ALIAS,
  type ProductReference,
  type SiteForms,
  TEMPORARY_ORDER_TEMPLATE_ALIAS,
  type TemporaryOrder,
} from '@crombolo/core'
import { withHeadScript, withPageStylesheet } from './assets.ts'
import { componentStackOf, trackComponent } from './component-stack.ts'
import { developerRender } from './component-tracker.ts'
import {
  type CommerceReads,
  emailScope,
  markPersonal,
  type PageActions,
  renderScope,
  type SharedFormMarkup,
  siteInScope,
} from './context.ts'
import {
  DEFERRED_TAGS,
  type DeferredRequest,
  type DeferredScope,
  isDeferredModule,
  isDeferredSource,
} from './deferred.ts'
import {
  currentReads,
  type DrawnEntry,
  drawnMarkup,
  handedDrawn,
  markedText,
  missed,
  outsideDrawing,
  recordDrawn,
  timedMetadata,
} from './developer-render.ts'
import {
  drawnData,
  drawnMissed,
  drawnReport,
  drawnTiming,
  type FoundComponent,
} from './developer-report.ts'
import type { EmailProps, EmailRenderResult } from './email.ts'
import { type ExtensionFieldsPort, NO_EXTENSION_FIELDS } from './extension-fields.ts'
import { formsScope, rememberFormFile } from './form-component.ts'
import type { RawHtml } from './html.ts'
import { beforeBodyEnd, ISLANDS_PATH, withIslandTags } from './islands.ts'
import { type Child, renderChild, renderToString } from './jsx-runtime.ts'
import type {
  PageOutcome,
  PageProps,
  PublishedContent,
  RequestMember,
  SearchParams,
} from './model.ts'
import { notFound } from './navigation.ts'
import { type PublishedCache, translate, urlsIn } from './published-cache.ts'
import type { SiteSearchPort } from './search.ts'
import { absoluteUrl, type Metadata, type SeoSiteDefaults } from './seo.ts'
import type { SiteServices } from './site.ts'
import type { ViewSnapshots } from './snapshots.ts'
import { type TemplateKind, templatesIn } from './templates.ts'
import { productReferencesIn } from './values.ts'

export interface ComponentModule {
  default: (props: PageProps) => Child | Promise<Child>
  /** Alias of the layout template to wrap this one in. */
  layout?: string
  /**
   * As Next.js's route segment config: `force-dynamic` is always personal;
   * `force-static` empties the request's values so the page can be shared.
   */
  dynamic?: 'auto' | 'force-dynamic' | 'force-static'
  /** Seconds copies of the page may be kept, or false for as long as it is unchanged. */
  revalidate?: number | false
  /** Search and sharing values worked out per request, laid over the page's own. */
  generateMetadata?: (props: PageProps) => Metadata | Promise<Metadata>
}

// biome-ignore lint/suspicious/noExplicitAny: an untyped page, as `PageProps` defaults to.
export interface LayoutProps<Properties = any> extends PageProps<Properties> {
  children: RawHtml
}

export interface RenderOptions {
  cache: PublishedCache
  componentsDir: string
  /**
   * Content-addressed copies of `componentsDir` to import from.
   *
   * Without one the renderer imports straight from `componentsDir`, which is what a
   * unit test wants and means an edited view is not picked up until the process
   * restarts — see `snapshots.ts` for why.
   */
  snapshots?: ViewSnapshots
  /** How long a page may take to render, layouts included; 0 for no limit. */
  renderTimeoutMs?: number
  /**
   * Where a page's island code is described, for the generation it rendered
   * with (story 209); by default the generation's own build.
   */
  islandsManifest?: (generation: string | undefined) => string | undefined
  /**
   * Components an extension owns (story 312): `<id>/<name>`, where the site has none
   * of its own. Each renders in the extension's process.
   */
  extensionComponents?: {
    module(alias: string): ComponentModule | undefined
    /** The alias of the template an extension offers under a type's name (stories 498, 520). */
    templateAlias?(type: string): string | undefined
  }
  /** The stylesheet every page links in its head (story 452): the server's Tailwind, hashed. */
  stylesheet?: () => string | undefined
  /** What a developer's report calls `componentsDir`, where that is a copy of the site's: `components`. */
  shownAs?: string
  /** What the forms under a folder of components say (story 741): read there, and not run. */
  siteForms?: (componentsDir: string) => SiteForms
  /** What draws and checks the fields of a form an extension makes (story 750). */
  extensionFields?: ExtensionFieldsPort
}

export const DEFAULT_RENDER_TIMEOUT_MS = 10_000

/** What a rendered page says about how its answer may be kept. */
export interface RenderedCaching {
  /** It read something that depends on who is asking, so it is never shared. */
  personal: boolean
  /** The template's own `revalidate`, overriding its type's and the site's lifetime. */
  revalidate?: number | false
  /**
   * The view files it rendered that mention `member` (story 263): the page
   * depends on who is signed in, and is shared only with signed-out visitors.
   */
  memberFiles?: string[]
  /** The purge tags of what it read from the shop (story 568). */
  commerceTags?: string[]
  /** Something it read from the shop was missing or old: the page is not kept. */
  commerceIncomplete?: boolean
}

export type RenderResult =
  | ({ status: 'ok'; html: string; content: PublishedContent } & RenderedCaching)
  /** A component threw a redirect or a refusal (story 206). */
  | ({ status: 'outcome'; outcome: Outcome; content: PublishedContent } & RenderedCaching)
  | { status: 'notFound' }
  /** The page names another to send its visitors to (`umbracoRedirect`). */
  | { status: 'redirect'; location: string; content: PublishedContent }
  | { status: 'noTemplate'; content: PublishedContent }
  | { status: 'error'; error: Error; content: PublishedContent }

/** Beside the answer of a developer render (story 799): what drew it. */
export type DeveloperRenderResult = RenderResult & { drawn?: DrawnReport }

const MAX_LAYOUT_DEPTH = 10

/** Why a finished render's signal is aborted: whatever still listens can let go. */
const RENDERED = new Error('The page has rendered.')

/**
 * A whole document gets `<!DOCTYPE html>`, which JSX has no way to write and
 * without which a browser renders in quirks mode. A page that writes its own,
 * or renders something other than a document, is left as it is.
 */
export function withDoctype(html: string): string {
  // A developer render's comments may be before it (story 799); the doctype is before them.
  return /^(?:<!--c~[^>]*-->)*\s*(?:<!--c~[^>]*-->)*<html[\s>]/i.test(html)
    ? `<!DOCTYPE html>${html}`
    : html
}
/** Umbraco's own guard against a login page that is itself protected. */
const MAX_ACCESS_SUBSTITUTIONS = 8

/**
 * What a public-access check decides for a page: render it, or render another
 * one in its place — the login page for a visitor who is not signed in, the
 * error page for a member who may not see it. Umbraco rewrites rather than
 * redirects, so the URL the visitor asked for is the URL they keep.
 */
export type AccessDecision = { status: 'allowed' } | { status: 'substitute'; contentKey: string }

/** Per-request context: who is asking, and what they are allowed to see. */
export interface RenderRequest {
  member?: RequestMember
  /** Whether whoever asks is signed in to the back office (story 750). */
  staff?: () => Promise<boolean>
  /**
   * The product a handle names in the shop's index (story 570), for an address beneath
   * a Product catalogue that no page answers; undefined when it names none.
   */
  productAt?: (handle: string) => Promise<ProductReference | undefined>
  /** The product a catalogue's product template draws, as `resolvePage` found it. */
  product?: ProductReference
  /** Story 738: the temporary order its template draws, on the Cart page or the home page. */
  order?: TemporaryOrder
  access?: (content: PublishedContent) => Promise<AccessDecision>
  /** Scheme and host the visitor used, for absolute addresses; `http://localhost` when absent. */
  origin?: string
  /** The address requested, as the visitor sent it. */
  url?: string
  /** Site-wide search and sharing values, or how to read them for the page's culture. */
  seo?: SeoSiteDefaults | ((culture: string | null) => Promise<SeoSiteDefaults>)
  /** Aborts when nobody is waiting for the page any more: the visitor disconnected. */
  signal?: AbortSignal
  /** Site search scoped to whoever is asking, for `search()`. */
  search?: SiteSearchPort
  /** A back-office preview of a draft: blocks with no component say so (story 184). */
  preview?: boolean
  /**
   * Draws it as a developer render (story 799): each component's place in comments, and a report
   * beside the answer. Only for someone who may ask for one.
   */
  developer?: boolean
  /** The signed-in member's anti-forgery token, written by `<AntiforgeryMeta />` (story 186). */
  antiforgery?: string
  /** The site's server actions, and what one answered the visitor with (story 219). */
  actions?: PageActions
  /** The request's headers, cookies among them, for `cookies()` and `headers()` (story 206). */
  headers?: Headers
  /** The site's services as whoever is asking, for `site()`. */
  site?: () => unknown
  /** On a status page, the outcome it is answering, for `usePage().outcome`. */
  outcome?: PageOutcome
  /** Signs a `'use deferred'` part's address; without it, parts render in place (story 263). */
  signDeferred?: (data: string) => string
  /** Renders only this part of the page, for its own request. */
  part?: DeferredRequest
  /**
   * The analytics script a visitor's page loads, by the key of the top-level page it is under
   * (story 602); undefined for none. Left out of previews and a workspace's site.
   */
  analytics?: (rootKey: string) => string | undefined
}

/** The query string as Next.js hands it to a page: a name given twice becomes an array. */
function queryOf(url: string): SearchParams {
  const query: SearchParams = {}
  let params: URLSearchParams
  try {
    params = new URL(url).searchParams
  } catch {
    return query
  }
  for (const [name, value] of params) {
    const seen = query[name]
    query[name] =
      seen === undefined ? value : Array.isArray(seen) ? [...seen, value] : [seen, value]
  }
  return query
}

/**
 * The query as a promise that marks the page personal once anything awaits it.
 * Handing the promise on, as spreading a page's props does, marks nothing. A
 * subclass, because `await` on a plain promise never calls its own `then`.
 */
class PersonalPromise<T> extends Promise<T> {
  static override get [Symbol.species]() {
    return Promise
  }
  // biome-ignore lint/suspicious/noThenProperty: marking the read is the point of it.
  override then<A = T, B = never>(
    onFulfilled?: ((value: T) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    markPersonal()
    return super.then(onFulfilled, onRejected)
  }
}

function personalPromise(query: SearchParams): Promise<SearchParams> {
  return new PersonalPromise<SearchParams>((resolve) => resolve(query))
}

/**
 * Whether an alias is a path that stays inside the components tree.
 *
 * `@crombolo/server` has the same rule as `isSafeAlias`; it is written again
 * here because render does not depend on server, and the two are checked
 * against each other in the suite.
 */
function isSafeComponentAlias(alias: string): boolean {
  if (alias.length === 0 || alias.startsWith('/') || alias.includes('\\')) return false
  if (/^[a-zA-Z]:/.test(alias)) return false
  return alias.split('/').every((part) => /^[A-Za-z0-9_-]+$/.test(part))
}

export class Renderer {
  #cache: PublishedCache
  #componentsDir: string
  #snapshots: ViewSnapshots | undefined
  /** Keyed by the generation that holds the view, so one swap retires them all. */
  #modules = new Map<string, ComponentModule>()
  #templatesBy = new Map<TemplateKind, Map<string, string>>()
  #importedFrom: string | undefined
  /** Per view file in the current generation: the files it or its imports have that mention `member`. */
  #memberFiles = new Map<string, string[]>()
  /** What a report's files export and import, in the current generation (story 799). */
  #viewFiles = new Map<string, ViewFile>()
  #renderTimeoutMs: number
  #islandsManifest: (generation: string | undefined) => string | undefined

  #extensionComponents: RenderOptions['extensionComponents']
  #stylesheet: RenderOptions['stylesheet']
  #siteForms: RenderOptions['siteForms']
  #shownAs: string
  #extensionFields: ExtensionFieldsPort

  constructor(options: RenderOptions) {
    this.#cache = options.cache
    // Resolved to an absolute path: a dynamic import of a relative specifier
    // resolves against this module, not the working directory.
    this.#componentsDir = resolve(options.componentsDir)
    this.#snapshots = options.snapshots
    this.#renderTimeoutMs = options.renderTimeoutMs ?? DEFAULT_RENDER_TIMEOUT_MS
    this.#extensionComponents = options.extensionComponents
    this.#stylesheet = options.stylesheet
    this.#siteForms = options.siteForms
    this.#shownAs = options.shownAs ?? basename(this.#componentsDir)
    this.#extensionFields = options.extensionFields ?? NO_EXTENSION_FIELDS
    this.#islandsManifest =
      options.islandsManifest ??
      ((generation) => (generation ? `${ISLANDS_PATH}/${generation}/manifest.json` : undefined))
  }

  /**
   * Drops this renderer's own map of views.
   *
   * On its own this changes nothing about what renders: the module registry
   * behind `import()` belongs to the runtime, so re-importing one path hands
   * back the same module whatever this map holds. What makes an edited view be
   * read is a snapshot at a new path.
   */
  invalidate(): void {
    this.#modules.clear()
  }

  /**
   * Where views are imported from now: a snapshot when there is one.
   *
   * A generation change clears this renderer's map. The runtime's registry keeps
   * the old modules either way, but holding our own references to generations
   * nobody renders would grow without limit.
   */
  #importDir(): string {
    const dir = this.#snapshots?.directory() ?? this.#componentsDir
    if (dir !== this.#importedFrom) {
      this.#modules.clear()
      this.#templatesBy.clear()
      this.#memberFiles.clear()
      this.#viewFiles.clear()
      this.#importedFrom = dir
    }
    return dir
  }

  /**
   * The files among `file` and what it imports from the views that mention
   * `member` (story 263). Read once per file per generation. A deferred part's
   * own source is left out, as it renders in its own request, and so is any
   * package, whose code cannot be read here.
   */
  #filesMentioningMember(file: string, seen = new Set<string>()): string[] {
    const known = this.#memberFiles.get(file)
    if (known) return known
    if (seen.has(file) || isDeferredSource(file)) return []
    seen.add(file)
    let source: string
    try {
      source = readFileSync(file, 'utf8')
    } catch {
      return []
    }
    const found: string[] = []
    try {
      if (/\bmember\b/.test(viewTranspiler.transformSync(source))) found.push(file)
      for (const { path } of viewTranspiler.scanImports(source)) {
        if (!path.startsWith('.')) continue
        const target = resolveView(join(dirname(file), path))
        if (target) found.push(...this.#filesMentioningMember(target, seen))
      }
    } catch {
      // A file that does not parse fails its render, which says so.
      found.push(file)
    }
    const unique = [...new Set(found)]
    this.#memberFiles.set(file, unique)
    return unique
  }

  /** A view file as a person reads it: `components/shared/layout.tsx`. */
  #shownPath(file: string): string {
    const dir = this.#importedFrom ?? this.#componentsDir
    return `${basename(this.#componentsDir)}/${relative(dir, file).split(sep).join('/')}`
  }

  /**
   * The file a view is imported from, inside the current generation.
   *
   * Not the file anybody edits — that is `sourceFor`, and the two differ by the
   * generation in between.
   */
  componentPath(alias: string): string | undefined {
    // An alias is a path under `components/`, so it may carry folders — but it
    // reaches here from the database, and a path from the database is a path
    // from a request. Each segment is checked rather than the whole string, so
    // `..`, an absolute path and a drive letter are all refused while
    // `content-types/homePage` resolves.
    if (!isSafeComponentAlias(alias)) return undefined
    const dir = this.#importDir()
    // A template may be a folder, as a Next.js route is, so its partials sit beside it.
    for (const file of [join(dir, `${alias}.tsx`), join(dir, alias, 'page.tsx')])
      if (existsSync(file)) return file
    return undefined
  }

  /**
   * Rewrites snapshot paths back to `componentsDir`, for anything a person reads: an
   * error, a log line, a stack trace. A snapshot names a directory nobody edits
   * and a generation they cannot act on, so naming it would send them to the
   * wrong file.
   *
   * Every generation, not just the current one: a stack can name a module loaded
   * from the generation before a swap.
   */
  inSource(text: string): string {
    const cacheDir = this.#snapshots?.cacheDir
    if (!cacheDir) return text
    const escaped = cacheDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return text.replaceAll(new RegExp(`${escaped}[/\\\\][0-9a-f]+`, 'g'), this.#componentsDir)
  }

  /** Renders the page a request resolves to; `host` lets hostnames root and localise it. */
  async render(route: string, host = '', request: RenderRequest = {}): Promise<RenderResult> {
    const found = await this.resolvePage(route, host, request)
    if ('status' in found) return found
    return this.renderModel(
      found.content,
      found.culture,
      found.product ? { ...request, product: found.product } : request,
    )
  }

  /**
   * The page a request is for and who may see it settled, not yet drawn, with the product
   * a catalogue's address names; or the answer when there is none to draw.
   */
  async resolvePage(
    route: string,
    host = '',
    request: RenderRequest = {},
  ): Promise<
    | { content: PublishedContent; culture: string | null; product?: ProductReference }
    | Extract<RenderResult, { status: 'notFound' | 'redirect' }>
  > {
    const resolved = await this.#cache.resolve(host, route)
    if (!resolved) return this.#resolveProduct(route, host, request)
    const { culture } = resolved
    if (resolved.redirect)
      return { status: 'redirect', location: resolved.redirect, content: resolved.content }
    const content = await this.#permitted(resolved.content, culture, request)
    return content ? { content, culture } : { status: 'notFound' }
  }

  /**
   * Story 570: an address no page answers, beneath a published Product catalogue, whose
   * last segment is a handle the shop's index holds: the catalogue's product template,
   * the catalogue its model and its access the page's.
   */
  async #resolveProduct(route: string, host: string, request: RenderRequest) {
    const notFound = { status: 'notFound' } as const
    const trimmed = route.replace(/\/+$/, '')
    const slash = trimmed.lastIndexOf('/')
    const handle = trimmed.slice(slash + 1)
    if (!request.productAt || slash < 0 || !handle) return notFound
    const parent = await this.#cache.resolve(host, trimmed.slice(0, slash) || '/')
    if (!parent || parent.redirect) return notFound
    if (parent.content.contentType.alias !== PRODUCT_CATALOGUE_TYPE_ALIAS) return notFound
    const product = await request.productAt(decodeURIComponent(handle).toLowerCase())
    if (!product) return notFound
    const content = await this.#permitted(parent.content, parent.culture, request)
    if (!content) return notFound
    // A substitute, such as the sign-in page, renders as itself.
    return { content, culture: parent.culture, ...(content === parent.content ? { product } : {}) }
  }

  /**
   * The page to render in place of this one, following the access check until it
   * is satisfied. Undefined means nothing can be shown — a rule naming a page
   * that no longer exists, which is a 404 rather than an open door.
   */
  async #permitted(
    content: PublishedContent,
    culture: string | null,
    request: RenderRequest,
  ): Promise<PublishedContent | undefined> {
    if (!request.access) return content
    let current = content
    for (let step = 0; step < MAX_ACCESS_SUBSTITUTIONS; step++) {
      const decision = await request.access(current)
      if (decision.status === 'allowed') return current
      if (decision.contentKey.toLowerCase() === current.key.toLowerCase()) return undefined
      const next = await this.#cache.byKey(decision.contentKey, culture)
      if (!next) return undefined
      current = next
    }
    return undefined
  }

  /**
   * Renders a given model rather than a routed one: preview renders a draft this
   * way, with the published tree for navigation.
   */
  async renderModel(
    content: PublishedContent,
    culture: string | null,
    request: RenderRequest = {},
  ): Promise<DeveloperRenderResult> {
    const template = await this.#templateFor(
      request.order
        ? TEMPORARY_ORDER_TEMPLATE_ALIAS
        : request.product
          ? PRODUCT_TEMPLATE_ALIAS
          : content.contentType.alias,
    )
    if (!template) return { status: 'noTemplate', content }
    if (!request.developer)
      return outsideDrawing(() => this.#renderPage(content, template, culture, request))
    return this.#developerPage(content, template, culture, request)
  }

  /** Story 799: the page with its components' places in comments, and what drew it. */
  async #developerPage(
    content: PublishedContent,
    template: string,
    culture: string | null,
    request: RenderRequest,
  ): Promise<DeveloperRenderResult> {
    const { result, drawing, ms } = await developerRender(() =>
      this.#renderPage(content, template, culture, request),
    )
    const found = await this.#componentsDrawn(drawing.entries)
    const { html, components, answeredBy, listedAs } = drawnReport(
      drawing,
      result.status === 'ok' ? result.html : undefined,
      found,
      (error) => this.describeError(error).message,
    )
    const file = this.componentPath(template)
    const drawn: DrawnReport = {
      ms,
      components,
      timing: drawnTiming(drawing, ms, listedAs),
      data: await drawnData(content, drawing),
      missed: drawnMissed(drawing, found),
      fields: drawing.fields.report,
      template: file
        ? { file: this.#onSite(this.#shownPath(file)) }
        : { file: null, extension: template.split('/')[0] as string },
    }
    if (result.status === 'outcome') {
      const by = answeredBy(result.outcome)
      if (by !== undefined) drawn.outcomeBy = by
    }
    if (result.status === 'error') {
      const { message, location } = this.describeError(result.error)
      drawn.error = { message, ...(location ? { location: this.#onSite(location) } : {}) }
    }
    return { ...result, ...(html === undefined ? {} : { html }), drawn } as DeveloperRenderResult
  }

  async #renderPage(
    content: PublishedContent,
    alias: string,
    culture: string | null,
    request: RenderRequest,
  ): Promise<RenderResult> {
    const caching: RenderedCaching = { personal: false }
    try {
      const html = await this.#withDeadline(alias, request.signal, (signal, rendering) =>
        this.#renderChain(content, alias, culture, request, signal, rendering, caching),
      )
      return html === undefined
        ? { status: 'noTemplate', content }
        : { status: 'ok', html, content, ...caching }
    } catch (error) {
      if (isOutcome(error)) return { status: 'outcome', outcome: error, content, ...caching }
      return { status: 'error', error: error as Error, content }
    }
  }

  /**
   * Renders an e-mail template to HTML: resolved in the current views as a
   * page's template is, under the same time limit, inside its layouts.
   *
   * Never throws. A failure comes back as a message a person can act on, naming
   * the template and the line under `components/` it failed on.
   */
  async renderEmail(alias: string, props: Omit<EmailProps, 'signal'>): Promise<EmailRenderResult> {
    if (!this.componentPath(alias)) return { status: 'missing' }
    try {
      const html = await this.#withDeadline(alias, undefined, (signal, rendering) =>
        outsideDrawing(() =>
          emailScope(() => this.#renderLayouts(alias, { ...props, signal }, rendering)),
        ),
      )
      return html === undefined ? { status: 'missing' } : { status: 'ok', html }
    } catch (error) {
      return { status: 'error', message: this.#emailFailure(alias, error) }
    }
  }

  /** `The e-mail template 'x' failed at components/x.tsx:12: <what it threw>`. */
  #emailFailure(alias: string, error: unknown): string {
    const { message, location } = this.describeError(error)
    return `The e-mail template '${alias}' failed${location ? ` at ${location}` : ''}: ${message}`
  }

  /**
   * What a template threw, for a person to act on: its message, the first line
   * under `components/` it failed on with the code around it, the component
   * stack where one was recorded, and the stack, all naming files somebody can
   * open.
   */
  describeError(error: unknown): ErrorDescription {
    const root = `${this.#componentsDir}${sep}`
    const shown = `${basename(this.#componentsDir)}/`
    const readable = (text: string) => this.inSource(text).replaceAll(root, shown)
    const message = readable(error instanceof Error ? error.message : String(error)).trim()
    const stack = error instanceof Error ? readable(error.stack ?? '') : ''
    const escaped = shown.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const frame = new RegExp(`${escaped}([^\\s:()]+\\.[jt]sx?):(\\d+)`).exec(stack)
    const components = componentStackOf(error)
    return {
      message,
      stack,
      ...(frame ? { location: frame[0] } : {}),
      ...(frame ? codeAround(this.#componentsDir, frame[1] as string, Number(frame[2])) : {}),
      ...(components ? { components } : {}),
    }
  }

  /** Runs a render under the time limit; the signal it hands on aborts when that runs out. */
  async #withDeadline<T>(
    alias: string,
    outer: AbortSignal | undefined,
    render: (signal: AbortSignal, rendering: { alias: string }) => Promise<T>,
  ): Promise<T> {
    const deadline = new AbortController()
    const signal = outer ? AbortSignal.any([deadline.signal, outer]) : deadline.signal
    const rendering = { alias }
    const timer =
      this.#renderTimeoutMs > 0
        ? setTimeout(
            () =>
              deadline.abort(
                new Error(
                  `Rendering '${rendering.alias}' took longer than ${this.#renderTimeoutMs}ms.`,
                ),
              ),
            this.#renderTimeoutMs,
          )
        : undefined
    let fail = () => {}
    const stopped = new Promise<never>((_, reject) => {
      fail = () => reject(signal.reason)
      if (signal.aborted) fail()
      else signal.addEventListener('abort', fail, { once: true })
    })
    stopped.catch(() => {})
    const work = render(signal, rendering)
    // Once the deadline has answered, a late failure has nobody left to tell.
    work.catch(() => {})
    try {
      return await Promise.race([work, stopped])
    } finally {
      clearTimeout(timer)
      // Bun keeps an `AbortSignal.any` signal, its sources and all they reach
      // alive while anything listens to it, so every render would be kept.
      signal.removeEventListener('abort', fail)
      deadline.abort(RENDERED)
    }
  }

  async #renderChain(
    content: PublishedContent,
    alias: string,
    culture: string | null,
    request: RenderRequest,
    signal: AbortSignal,
    rendering: { alias: string },
    caching: RenderedCaching,
  ): Promise<string | undefined> {
    const used = new Set<string>()
    const page = await this.#load(alias, used)
    if (!page) return undefined
    const said = this.#siteForms?.(this.#importDir())
    const drawnBy = new Map<string, { path: string; component: unknown }>()
    const formMarkup = await this.formComponents(used, said, drawnBy)
    const dynamic = page.dynamic ?? 'auto'
    const shared = dynamic === 'force-static'
    if (typeof page.revalidate === 'number' || page.revalidate === false)
      caching.revalidate = page.revalidate
    // A static page reads nothing of the request, so what it marks is thrown away.
    const personal = { value: dynamic === 'force-dynamic' }
    const member = shared ? undefined : request.member
    const nav = await this.#cache.navigation(culture)
    const snapshot = await this.#cache.snapshot()
    const words = (key: string) => translate(snapshot, key, culture)
    const noWords = (key: string) =>
      missed({ kind: 'dictionary', key, culture: culture ?? snapshot.defaultCulture ?? null })
    const dictionary = request.developer
      ? (key: string) => {
          const text = words(key)
          if (!text) noWords(key)
          return text
        }
      : words
    // Menus are few, so all of them are read now, their media in one lookup,
    // and `menu()` stays synchronous for the views.
    const menus = await this.#cache.menus(culture)
    const menu = (alias: string) => menus.get(alias.trim().toLowerCase())?.items ?? []
    const root = nav.ancestors(content).at(-1) ?? content
    const settings = (await this.#cache.settings(root.key, culture)) ?? null
    currentReads()?.draws(content, {
      settings,
      member,
      language: culture ?? snapshot.defaultCulture ?? null,
    })
    const origin = (request.origin ?? 'http://localhost').replace(/\/$/, '')
    const props: PageProps = {
      model: content,
      nav,
      culture,
      dictionary,
      menu,
      settings,
      member,
      request: { origin, url: request.url ?? `${origin}/` },
      searchParams: shared
        ? Promise.resolve({})
        : personalPromise(queryOf(request.url ?? `${origin}/`)),
      outcome: request.outcome,
      ...(request.order ? { order: request.order } : {}),
      urls: {
        absolute: (target) => absoluteUrl(target.url, origin),
        alternates: (target) => urlsIn(snapshot, target.key),
      },
      seo: (typeof request.seo === 'function' ? await request.seo(culture) : request.seo) ?? {
        siteName: '',
        indexable: true,
      },
      signal,
    }

    const posted = request.actions?.flash
    const forms =
      said && said.forms.length + said.problems.length > 0
        ? formsScope(
            said,
            {
              ...(await this.#cache.fieldTools(culture, request.developer ? noWords : undefined)),
              dictionary,
              extensionFields: {
                ...this.#extensionFields,
                staff: async () => (await request.staff?.()) === true,
              },
              component: (file) => {
                const found = drawnBy.get(file)
                if (found) used.add(found.path)
                return found?.component
              },
            },
            posted?.form ? { ...posted.form, state: posted.state } : undefined,
          )
        : undefined
    const metadata: { value?: Metadata } = {}
    const islands = { used: false }
    const commerce: CommerceReads = { tags: new Set(), incomplete: false }
    const deferred: DeferredScope | undefined = request.signDeferred
      ? { inPart: request.part !== undefined, sign: request.signDeferred, used: false }
      : undefined
    // Inside the page's scope, so any component can ask for it with `usePage()`.
    try {
      const html = await renderScope(
        props,
        async () => {
          if (request.part) return this.#renderPart(request.part)
          // Story 570: the product a catalogue's address names, or the not-found page.
          if (request.product) {
            const shop = (siteInScope() as SiteServices | undefined)?.commerce
            const found = (await shop?.products([request.product]))?.[0]
            if (!found) notFound()
            props.product = found
          }
          // Story 567: every product the page and its blocks name, in one call to the shop.
          const products = productReferencesIn(content.properties)
          if (products.length > 0)
            await (siteInScope() as SiteServices | undefined)?.commerce.prime(products)
          if (page.generateMetadata)
            metadata.value = await timedMetadata(() => page.generateMetadata?.(props))
          return this.#renderLayouts(alias, props, rendering, used)
        },
        {
          search: request.search,
          preview: request.preview,
          antiforgery: request.antiforgery,
          blockComponent: (blockAlias) => this.blockComponent(blockAlias, used),
          formMarkup,
          ...(forms ? { forms } : {}),
          extensionComponent: (use) =>
            this.#extensionComponents?.module(use)?.default as
              | ((props: object) => Child | Promise<Child>)
              | undefined,
          request: { headers: shared ? new Headers() : (request.headers ?? new Headers()) },
          site: request.site,
          personal: shared ? { value: false } : personal,
          metadata,
          islands,
          actions: request.actions,
          deferred,
          commerce,
        },
      )
      if (html === undefined || request.part) return html
      const stylesheet = this.#stylesheet?.()
      const styled = stylesheet ? withPageStylesheet(html, stylesheet) : html
      const counted = request.preview ? undefined : request.analytics?.(root.key)
      const tracked = counted ? withHeadScript(styled, counted) : styled
      const withParts = deferred?.used ? beforeBodyEnd(tracked, DEFERRED_TAGS) : tracked
      if (!islands.used) return withParts
      // The generation the views were imported from, so the page loads the code built with them.
      const manifest = this.#islandsManifest(
        this.#importedFrom && this.#snapshots ? basename(this.#importedFrom) : undefined,
      )
      return manifest ? withIslandTags(withParts, manifest) : withParts
    } finally {
      const files = [...new Set([...used].flatMap((file) => this.#filesMentioningMember(file)))]
      if (files.length > 0) caching.memberFiles = files.map((file) => this.#shownPath(file))
      caching.personal = !shared && (personal.value || (member !== undefined && files.length > 0))
      if (commerce.tags.size > 0) caching.commerceTags = [...commerce.tags]
      if (commerce.incomplete) caching.commerceIncomplete = true
    }
  }

  /** A shown path by the site's own folder, which a workspace's views are a copy of. */
  #onSite = (shown: string) => shown.replace(/^[^/]+/, () => this.#shownAs)

  /** A view of this generation, with what it exports and imports: read once, for a report. */
  async #viewFile(file: string): Promise<ViewFile | undefined> {
    const known = this.#viewFiles.get(file)
    if (known) return known
    try {
      const source = readFileSync(file, 'utf8')
      const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
      const view = {
        source,
        exports: new Map(Object.entries(module).map(([name, value]) => [value, name])),
        imports: viewTranspiler.scanImports(source).flatMap(({ path, kind }) => {
          if (kind !== 'import-statement' || !path.startsWith('.')) return []
          const target = resolveView(join(dirname(file), path))
          return target ? [target] : []
        }),
      }
      this.#viewFiles.set(file, view)
      return view
    } catch {
      return undefined
    }
  }

  /** Each component a developer render recorded, with its file: by its own function, else its name. */
  async #componentsDrawn(entries: readonly DrawnEntry[]): Promise<Map<number, FoundComponent>> {
    const views = this.#importedFrom ?? this.#componentsDir
    const templateFile = (entry: DrawnEntry) => {
      if (!entry.alias) return undefined
      const alias = entry.kind === 'block' ? this.#templates('type').get(entry.alias) : entry.alias
      return alias === undefined ? undefined : this.componentPath(alias)
    }
    const moduleFile = (module: string) => resolveView(join(views, module))
    const files = new Map<string, ViewFile>()
    const waiting = entries.flatMap((entry) => {
      const file = entry.module ? moduleFile(entry.module) : templateFile(entry)
      // An island's module may be code for the browser alone.
      return file && entry.kind !== 'island' ? [file] : []
    })
    for (let file = waiting.pop(); file; file = waiting.pop()) {
      if (files.has(file)) continue
      const view = await this.#viewFile(file)
      if (!view) continue
      files.set(file, view)
      waiting.push(...view.imports)
    }
    const exported = new Map<unknown, string>()
    for (const [file, view] of files)
      for (const value of view.exports.keys())
        if (typeof value === 'function' && !exported.has(value)) exported.set(value, file)
    const own = new Set<unknown>(Object.values(await import('./index.ts')))
    const found = new Map<number, FoundComponent>()
    /** The file of each found, as it is on disk. */
    const at = new Map<number, string>()

    const declaredIn = (entry: DrawnEntry, name: string): string | undefined => {
      const declares = (file: string) =>
        new RegExp(`\\b(?:function\\*?|const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\b`).test(
          files.get(file)?.source ?? '',
        )
      for (let by = entry.by; by !== undefined; by = entries[by - 1]?.by) {
        const file = at.get(by)
        if (file && declares(file)) return file
      }
      const all = [...files.keys()].filter(declares)
      return all.length === 1 ? all[0] : undefined
    }

    for (const entry of entries) {
      const said = typeof entry.type === 'function' ? entry.type.name : ''
      const name = said && said !== 'default' && /^[\w$]+$/.test(said) ? said : undefined
      const extension =
        entry.extension ??
        (entry.alias && !entry.missing && !templateFile(entry) && !exported.has(entry.type)
          ? (entry.kind === 'block'
              ? this.#extensionComponents?.templateAlias?.(entry.alias)
              : entry.alias
            )?.split('/')[0]
          : undefined)
      if (extension || entry.missing) {
        found.set(entry.id, {
          name: entry.name ?? entry.alias ?? 'Anonymous',
          file: null,
          ...(extension ? { extension } : {}),
        })
        continue
      }
      if (!entry.module && own.has(entry.type)) {
        found.set(entry.id, { name: name ?? 'Anonymous', file: null, own: true })
        continue
      }
      const file = entry.module
        ? moduleFile(entry.module)
        : (exported.get(entry.type) ?? (name ? declaredIn(entry, name) : undefined))
      if (file) at.set(entry.id, file)
      const shown =
        file && this.#onSite(this.#shownPath(file.replace(/\.deferred-source(\.[jt]sx?)$/, '$1')))
      found.set(entry.id, {
        name:
          entry.name ??
          (entry.kind === 'template' ? entry.alias?.split('/').at(-1) : undefined) ??
          name ??
          (shown ? nameOfFile(shown) : 'Anonymous'),
        file: shown ?? (entry.module ? `${this.#shownAs}/${entry.module}` : null),
        ...(file && isDeferredModule(files.get(file)?.source ?? '') ? { part: true } : {}),
      })
    }
    return found
  }

  /** A `'use deferred'` part alone, for its own request: its module's export, rendered in place. */
  async #renderPart(part: DeferredRequest): Promise<string | undefined> {
    const segments = part.module.split('/')
    const safe =
      /\.[jt]sx?$/.test(part.module) &&
      segments.every((segment) => /^[A-Za-z0-9_.-]+$/.test(segment) && !/^\.+$/.test(segment))
    if (!safe) return undefined
    const file = join(this.#importDir(), ...segments)
    if (!existsSync(file)) return undefined
    const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
    const render = module[part.exportName]
    if (typeof render !== 'function') return undefined
    return renderToString((render as (props: object) => Child)({ ...part.props }))
  }

  /** Generic over its props: a page's, or an e-mail's. */
  async #renderLayouts<Props extends object>(
    alias: string,
    props: Props,
    rendering: { alias: string },
    used?: Set<string>,
  ): Promise<string | undefined> {
    let currentAlias: string | undefined = alias
    let body: RawHtml | undefined
    let depth = 0

    // Walk the layout chain outwards: the page renders first, then each layout
    // wraps the result. A cycle would otherwise hang the request.
    while (currentAlias && depth < MAX_LAYOUT_DEPTH) {
      rendering.alias = currentAlias
      const module = await this.#load(currentAlias, used)
      if (!module)
        return depth === 0 || body === undefined ? undefined : withDoctype(markedText(body))
      const render = module.default as unknown as (props: object) => Child | Promise<Child>
      const layoutProps = body === undefined ? props : { ...props, children: body }
      const drawing = currentAlias
      const inside = body
      const text = recordDrawn(
        {
          kind: depth === 0 ? 'template' : 'layout',
          type: render,
          alias: drawing,
          props: layoutProps as Record<string, unknown>,
        },
        () => {
          if (inside) handedDrawn(inside)
          return trackComponent(drawing, () => renderChild(render(layoutProps) as Child))
        },
      )
      body = drawnMarkup(await text)
      currentAlias = module.layout
      depth += 1
    }
    if (depth >= MAX_LAYOUT_DEPTH) {
      throw new Error(
        `Layout chain for '${alias}' is longer than ${MAX_LAYOUT_DEPTH}; is it a cycle?`,
      )
    }
    return body === undefined ? undefined : withDoctype(markedText(body))
  }

  /**
   * The template that draws a page type (story 498): the site's file of the
   * type's name under `content-types/`, else an extension's template of that name.
   * Undefined for a type with no page of its own.
   */
  templateOf(type: string): string | undefined {
    return this.#templates('type').get(type) ?? this.#extensionComponents?.templateAlias?.(type)
  }

  /** As `templateOf`; with none, asked again once a look at the views under way is done (story 609). */
  async #templateFor(type: string): Promise<string | undefined> {
    const found = this.templateOf(type)
    if (found || !this.#snapshots) return found
    await this.#snapshots.settle()
    return this.templateOf(type)
  }

  #templates(kind: TemplateKind): Map<string, string> {
    const dir = this.#importDir()
    // A snapshot never changes; the site's own folder may, under a test or a watch.
    if (!this.#snapshots) return templatesIn(dir, kind)
    let found = this.#templatesBy.get(kind)
    if (!found) {
      found = templatesIn(dir, kind)
      this.#templatesBy.set(kind, found)
    }
    return found
  }

  /**
   * A block's component (stories 184, 520): the file of its element type's alias under
   * `components/content-types/`, in any sub-folder, else an extension's template of
   * that name. The alias is one plain segment, so it never reaches outside the folder.
   */
  async blockComponent(alias: string, used?: Set<string>) {
    if (!/^[A-Za-z0-9_-]+$/.test(alias)) return undefined
    const found =
      this.#templates('type').get(alias) ?? this.#extensionComponents?.templateAlias?.(alias)
    if (!found) return undefined
    const module = await this.#load(found, used)
    return module?.default as ((props: never) => Child | Promise<Child>) | undefined
  }

  /**
   * Loads the forms a page may draw (story 741) before it renders: each is told its file, by
   * which what it says is found, and a page is counted as using one only where it imports it, or
   * draws the one an editor picked. Answers the markup of `components/forms/default.tsx`.
   */
  async formComponents(
    used?: Set<string>,
    said?: SiteForms,
    /** Filled with each of `said`, by its file. */
    drawnBy?: Map<string, { path: string; component: unknown }>,
  ): Promise<SharedFormMarkup | undefined> {
    // One that cannot be read says so where it is drawn, whatever its file exports it as.
    const defined = new Map<string, string | undefined>([
      ...(said?.problems ?? []).map((one) => [one.file, undefined] as const),
      ...(said?.forms ?? []).map((one) => [one.file, one.component] as const),
    ])
    for (const [file, component] of defined) {
      try {
        const path = this.componentPath(file.replace(/\.tsx$/, ''))
        if (!path) continue
        const module = (await import(pathToFileURL(path).href)) as Record<string, unknown>
        for (const one of component ? [module[component]] : Object.values(module))
          rememberFormFile(one, file)
        if (component) drawnBy?.set(file, { path, component: module[component] })
      } catch (error) {
        console.warn(`The form '${file}' did not load: ${(error as Error).message}`)
      }
    }
    const shared = this.#templates('form').get('default')
    if (!shared || defined.has(`${shared}.tsx`)) return undefined
    try {
      return (await this.#load(shared, used))?.default as SharedFormMarkup | undefined
    } catch (error) {
      console.warn(`The form component '${shared}' did not load: ${(error as Error).message}`)
      return undefined
    }
  }

  async #load(alias: string, used?: Set<string>): Promise<ComponentModule | undefined> {
    const file = this.componentPath(alias)
    // The site's own component wins; an extension's renders in its own process.
    if (!file) return this.#extensionComponents?.module(alias)
    used?.add(file)
    // The path carries the generation, so one entry per view per generation and
    // a swap never answers from the generation before it.
    const cached = this.#modules.get(file)
    if (cached) return cached

    const module = (await import(pathToFileURL(file).href)) as ComponentModule
    if (typeof module.default !== 'function') {
      throw new Error(`Template '${alias}' does not export a default function.`)
    }
    this.#modules.set(file, module)
    return module
  }
}

interface ViewFile {
  source: string
  /** The name each value is exported by. */
  exports: Map<unknown, string>
  imports: string[]
}

/** A default export with no name of its own, by its file: `components/shared/card.tsx` is `card`. */
function nameOfFile(shown: string): string {
  const [folder, name] = shown.split('/').slice(-2)
  const file = (name ?? folder ?? shown).replace(/\.[jt]sx?$/, '')
  return file === 'page' || file === 'index' ? (folder ?? file) : file
}

const viewTranspiler = new Bun.Transpiler({ loader: 'tsx' })

/** A relative import's file in the views: as written, or with the extension it leaves off. */
function resolveView(path: string): string | undefined {
  for (const candidate of [
    path,
    ...['.tsx', '.ts', '.jsx', '.js'].map((extension) => `${path}${extension}`),
    ...['index.tsx', 'index.ts'].map((name) => join(path, name)),
  ])
    if (/\.[jt]sx?$/.test(candidate) && existsSync(candidate)) return candidate
  return undefined
}

/** What a template threw, for a person to act on (`Renderer.describeError`). */
export interface ErrorDescription {
  message: string
  /** The first line under `components/` it failed on: `components/card.tsx:12`. */
  location?: string
  stack: string
  /** The lines around that one (story 214). */
  code?: { line: number; lines: Array<{ number: number; text: string }> }
  /** The components rendering when it was thrown, outermost first (story 214). */
  components?: readonly string[]
}

const CODE_CONTEXT = 5

/** The lines either side of `line` in a file under `components/`, or nothing when it can't be read. */
function codeAround(
  componentsDir: string,
  file: string,
  line: number,
): Pick<ErrorDescription, 'code'> {
  const path = resolve(componentsDir, file)
  if (!path.startsWith(`${resolve(componentsDir)}${sep}`)) return {}
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return {}
  }
  const all = text.split('\n')
  if (line < 1 || line > all.length) return {}
  const from = Math.max(1, line - CODE_CONTEXT)
  const to = Math.min(all.length, line + CODE_CONTEXT)
  const lines = []
  for (let number = from; number <= to; number++)
    lines.push({ number, text: all[number - 1] as string })
  return { code: { line, lines } }
}
