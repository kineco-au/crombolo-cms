/**
 * Context for page templates: the page being rendered from any component, a
 * value of the template's own handed down without props, and ids unique to the
 * render.
 *
 * React carries context down an element tree it renders later. This runtime
 * renders as it goes — a component's children have rendered before it runs —
 * so the values live in storage scoped to the render instead, which follows
 * every call and every `await` inside it and nothing outside it. Two requests
 * rendering at once each see their own.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ActionState } from '@crombolo/common'
import type {
  ChoiceOption,
  ChoiceSource,
  Product,
  SiteForms,
  SubmittedValues,
} from '@crombolo/core'
import { knownActionId } from './action-ids.ts'
import type { DeferredScope } from './deferred.ts'
import { decisionOf, noActionSaid } from './entry-decisions.ts'
import type { ExtensionFieldsPort } from './extension-fields.ts'
import type { Child } from './jsx-runtime.ts'
import type { PageProps } from './model.ts'
import type { SiteSearchPort } from './search.ts'
import type { Metadata } from './seo.ts'

interface RenderScope {
  page: PageProps | undefined
  /** An e-mail template is rendering: there is no page to ask for. */
  email?: boolean
  /** The site search the server scoped to the person asking, when it provides one. */
  search?: SiteSearchPort
  contexts: ReadonlyMap<symbol, unknown>
  /** Shared by every scope a provider opens inside one render, so ids stay unique. */
  ids: { next: number }
  /** A block's component by element type alias, from the page's own views generation. */
  blockComponent?: BlockComponentLoader
  /** An extension's component, `<id>/<name>`, for `<Extension use>` (story 312). */
  extensionComponent?: ExtensionComponentLoader
  /** A form's component by its alias, else the site's default one (story 096). */
  formMarkup?: SharedFormMarkup
  /** The forms made by `defineForm`, as the server read them (story 741). */
  forms?: FormsInScope
  /** A draft is being previewed in the back office. */
  preview?: boolean
  /** The signed-in member's anti-forgery token, for `<AntiforgeryMeta />`. */
  antiforgery?: string
  /** The request's own values, for `cookies()` and `headers()`; empty for a static page. */
  request?: RequestValues
  /** The site's services as the visitor, for `site()`. */
  site?: () => unknown
  /** Set once the page reads anything that depends on who is asking (story 206). */
  personal?: { value: boolean }
  /** What the page's `generateMetadata` returned, for `<SeoHead>`. */
  metadata?: { value?: Metadata }
  /** Set once anything on the page renders an island, so the loader is linked (story 209). */
  islands?: { used: boolean }
  /** The site's server actions, and what one answered the visitor just now (story 219). */
  actions?: PageActions
  /** How `'use deferred'` parts render here (story 263). */
  deferred?: DeferredScope
  /** What the page read from the shop (story 568). */
  commerce?: CommerceReads
}

/**
 * What a page read from the shop (story 568): the purge tags of every item, and
 * whether any answer was older than it should be or missing, so the page is not kept.
 */
export interface CommerceReads {
  tags: Set<string>
  incomplete: boolean
  /**
   * The page's products, fetched in one call before it is drawn (story 567), by id
   * and by handle; null for one the shop does not have.
   */
  products?: Map<string, Product | null>
  /** Whether a listing has read the address already: only the first one does (story 571). */
  listingRead?: boolean
}

/** The address of the page being drawn, without marking it personal; undefined outside one. */
export function currentPageUrl(): string | undefined {
  return store.getStore()?.page?.request.url
}

/** The page being drawn as a message names it, whatever its address was asked with; undefined outside one. */
export function currentPagePath(): string | undefined {
  const page = store.getStore()?.page
  if (!page) return undefined
  const { url } = page.model ?? {}
  return url && url !== '#' ? url : new URL(page.request.url, 'http://localhost').pathname
}

const told = new Set<string>()

/** Says on the console what is wrong with a page, the first time it is found and no more. */
export function warnOnce(message: string): void {
  if (told.has(message)) return
  told.add(message)
  console.warn(message)
}

/** What the page being drawn has read from the shop; undefined outside a page. */
export function commerceReads(): CommerceReads | undefined {
  return store.getStore()?.commerce
}

/** What drawing a site's forms needs of the page they are on (story 741). */
export interface FormsInScope {
  said: SiteForms
  /** A word in the page's language, its `{#key}`s the dictionary's. */
  word(text: string): string
  /** What a list drawn from a source offers in it. */
  choices(source: ChoiceSource): ChoiceOption[]
  /** A dictionary item's words in it, as the page is given them. */
  dictionary(key: string): string
  /** What draws the fields an extension makes, and whether who asks is signed in to the back office. */
  extensionFields: ExtensionFieldsPort & { staff(): Promise<boolean> }
  /** The component of the form in a file, for one an editor picked. */
  component(file: string): unknown
  /** How many of each the page has drawn, by alias. */
  drawn: Map<string, number>
  /** The form the visitor sent, returned to with what its action said. */
  answered?: PostedForm & { state: ActionState }
}

/** Which of a page's forms was sent, and what was typed in it. */
export interface PostedForm {
  form: string
  instance: number
  values?: SubmittedValues
}

/**
 * A page's server actions: the result the visitor returned with, and, where a
 * caller says so itself, each one's id; otherwise any action this process loaded.
 */
export interface PageActions {
  idOf?(action: unknown): string | undefined
  flash?: { id: string; state: ActionState; form?: PostedForm }
  /** Story 724: the signed field each action form and island call carries, where a workspace or a preview draws the page. */
  place?: string
}

/** What `cookies()` and `headers()` read: the request's, or nothing for a static page. */
export interface RequestValues {
  headers: Headers
  /** The caller's address, as the site's trusted proxies give it; on a route or an action only. */
  address?: string
  /** The host the request was made to, when no Host header says so; on a route or an action only. */
  host?: string
}

/** Loads the default export of a block type's template, or nothing when there is none. */
export type BlockComponentLoader = (
  alias: string,
) => Promise<((props: never) => Child | Promise<Child>) | undefined>

/** What a page render carries besides its props: the search, blocks, and whether it is a preview. */
/** An extension's component as a render function, or undefined when no extension offers it. */
export type ExtensionComponentLoader = (
  alias: string,
) => ((props: object) => Child | Promise<Child>) | undefined

/** What `components/forms/default.tsx` exports: the markup of each form without its own. */
export type SharedFormMarkup = (props: never) => Child

export interface RenderScopeOptions {
  search?: SiteSearchPort
  blockComponent?: BlockComponentLoader
  extensionComponent?: ExtensionComponentLoader
  formMarkup?: SharedFormMarkup
  forms?: FormsInScope
  preview?: boolean
  antiforgery?: string
  request?: RequestValues
  site?: () => unknown
  personal?: { value: boolean }
  metadata?: { value?: Metadata }
  islands?: { used: boolean }
  actions?: PageActions
  deferred?: DeferredScope
  commerce?: CommerceReads
}

/**
 * Kept on `globalThis` so that two copies of this module, a site's and the
 * server's, share one store rather than each seeing nothing of the other's.
 */
const KEY = Symbol.for('crombolo.render-scope')
const shared = globalThis as Record<symbol, unknown>
if (!shared[KEY]) shared[KEY] = new AsyncLocalStorage<RenderScope>()
const store = shared[KEY] as AsyncLocalStorage<RenderScope>

/** Runs a render with `page` available to `usePage()`, and ids counted from zero. */
export function renderScope<T>(
  page: PageProps,
  render: () => T,
  options: RenderScopeOptions = {},
): T {
  return store.run({ page, ...options, contexts: new Map(), ids: { next: 0 } }, render)
}

/**
 * Runs a route handler (story 211): 206's `cookies()`, `headers()` and `site()`
 * read this request, and there is no page.
 */
export function requestScope<T>(request: RequestValues, site: () => unknown, run: () => T): T {
  return store.run({ page: undefined, request, site, contexts: new Map(), ids: { next: 0 } }, run)
}

/**
 * Runs a call of the site's services made for a page rendering in another process (story
 * 717): the page's culture, address and request are its own, and `personal` says whether
 * the answer depends on who is asking.
 */
export function servicesScope<T>(
  page: {
    culture: string | null
    url: string
    request: RequestValues
    personal: { value: boolean }
  },
  run: () => T,
): T {
  const { culture, url, request, personal } = page
  const props = { culture, request: { origin: '', url } } as PageProps
  return store.run({ page: props, request, personal, contexts: new Map(), ids: { next: 0 } }, run)
}

/** Whether a page's template, or an e-mail's, is being drawn. */
export function drawingTemplate(): boolean {
  const scope = store.getStore()
  return scope?.page !== undefined || scope?.email === true
}

/** Runs an e-mail template's render: ids and context work, and there is no page. */
export function emailScope<T>(render: () => T): T {
  return store.run({ page: undefined, email: true, contexts: new Map(), ids: { next: 0 } }, render)
}

const NO_PAGE_IN_EMAIL = 'an e-mail template has no page; read what it needs from its props.'

/** Something that needs the page being drawn was asked for where there is none. */
export class OutsidePageError extends Error {}

function within(caller: string): RenderScope {
  const scope = store.getStore()
  if (!scope)
    throw new OutsidePageError(
      `${caller} can only be called while a page is rendering: in a component, not at the top of a module or later in a timer.`,
    )
  return scope
}

/**
 * The page being rendered, from any component: `model`, `nav`, `culture`,
 * `member`, `signal` and the rest of what a template is given. Name the page's
 * generated interface to type it: `usePage<HomePage>()`.
 */
// biome-ignore lint/suspicious/noExplicitAny: an untyped page, as `PageProps` defaults to.
export function usePage<Properties = any>(): PageProps<Properties> {
  const { page, email } = within('usePage()')
  if (email) throw new Error(`usePage() was called while ${NO_PAGE_IN_EMAIL}`)
  if (!page)
    throw new Error('usePage() was called inside a context Provider rendered outside a page.')
  return page as PageProps<Properties>
}

/** The page and the site search for `search()`, which lives in `search.ts`. */
export function currentSiteSearch(): { page: PageProps; search: SiteSearchPort | undefined } {
  const scope = within('search()')
  if (scope.email) throw new Error(`search() was called while ${NO_PAGE_IN_EMAIL}`)
  if (!scope.page)
    throw new Error('search() was called inside a context Provider rendered outside a page.')
  return { page: scope.page, search: scope.search }
}

/** The id a server action answers at, or undefined for any other function. */
export function actionIdOf(action: unknown): string | undefined {
  const own = store.getStore()?.actions?.idOf
  return own ? own(action) : knownActionId(action)
}

/**
 * The id a server action answers at, for `<form action={…}>` and an island's
 * props (story 219); a function from anywhere but `components/actions/` fails the render.
 */
export function actionIdFor(action: unknown, where: string): string {
  const id = actionIdOf(action)
  if (id) return id
  const decided = decisionOf(action)
  if (decided) throw new Error(noActionSaid(where, decided))
  throw new Error(
    `${where} is given a function that is not one of the site's server actions. An action is exported from a module under components/actions/, and imported from there.`,
  )
}

/**
 * Where an action's form returns, and the member's token: the hidden fields
 * every action form carries.
 */
export function actionFormFields(): {
  returnTo: string
  antiforgery: string | undefined
  place: string | undefined
} {
  const scope = store.getStore()
  const url = scope?.page?.request.url
  let returnTo = '/'
  if (url) {
    const parsed = new URL(url, 'http://localhost')
    returnTo = `${parsed.pathname}${parsed.search}`
  }
  return { returnTo, antiforgery: memberAntiforgery(scope), place: scope?.actions?.place }
}

/** Story 724: where the page drawing an island's call was drawn, signed; undefined on the live site. */
export function actionPlace(): string | undefined {
  return store.getStore()?.actions?.place
}

/** The member's token, which makes the page theirs. */
function memberAntiforgery(scope: RenderScope | undefined): string | undefined {
  if (!scope?.page?.member || !scope.antiforgery) return undefined
  if (scope.personal) scope.personal.value = true
  return scope.antiforgery
}

/** How `'use deferred'` parts render in this one, if it is a page. */
export function currentDeferred(): DeferredScope | undefined {
  return store.getStore()?.deferred
}

/** The page rendering and its culture, or undefined outside a page. */
export function currentPlace(): { key: string; culture: string | null } | undefined {
  const page = store.getStore()?.page
  return page ? { key: page.model.key, culture: page.culture } : undefined
}

/**
 * What a server action answered, when the visitor has just been returned here
 * from it (story 219): `undefined` on an ordinary visit. Reading it makes the
 * page private, as reading cookies does.
 */
export function actionState<T = unknown>(action: unknown): ActionState<T> | undefined {
  const scope = within('actionState()')
  const id = actionIdFor(action, 'actionState()')
  if (scope.personal) scope.personal.value = true
  const flash = scope.actions?.flash
  return flash?.id === id ? (flash.state as ActionState<T>) : undefined
}

/** The signed-in member's anti-forgery token for this render, or undefined for a visitor. */
/** The loader for an extension's components, while a page renders; undefined outside one. */
export function currentExtensionComponent(): ExtensionComponentLoader | undefined {
  return store.getStore()?.extensionComponent
}

export function currentAntiforgery(): string | undefined {
  return memberAntiforgery(within('<AntiforgeryMeta />'))
}

/**
 * An id unique within this render, for tying a label to its input or an
 * `aria-describedby` to its text. Not for CSS selectors: the colons need escaping.
 */
export function useId(): string {
  return `:b${within('useId()').ids.next++}:`
}

export interface ProviderProps<T> {
  value: T
  /**
   * A function, unlike React: children written plainly have already rendered by
   * the time the provider runs, so they could not see its value.
   */
  children: () => Child
}

/** A context: render it, or its `Provider`, to hand a value to everything inside. */
export interface Context<T> {
  (props: ProviderProps<T>): Child
  readonly Provider: (props: ProviderProps<T>) => Child
  readonly defaultValue: T
  readonly key: symbol
}

/**
 * A value handed down without props:
 *
 * ```tsx
 * const Theme = createContext('light')
 * <Theme.Provider value="dark">{() => <Sidebar />}</Theme.Provider>
 * // and in Sidebar, however deep: useContext(Theme)
 * ```
 */
export function createContext<T>(defaultValue: T): Context<T> {
  const key = Symbol('context')
  const Provider = ({ value, children }: ProviderProps<T>): Child => {
    if (typeof children !== 'function')
      throw new Error(
        'A context Provider takes its children as a function, {() => <Sidebar />}. Written plainly they have already rendered, without its value.',
      )
    const outer = store.getStore()
    const contexts = new Map(outer?.contexts)
    contexts.set(key, value)
    return store.run(
      { ...outer, page: outer?.page, contexts, ids: outer?.ids ?? { next: 0 } },
      children,
    )
  }
  return Object.assign(Provider, { Provider, defaultValue, key }) as Context<T>
}

/** The value of the nearest provider of `context` around this component, or its default. */
export function useContext<T>(context: Context<T>): T {
  const contexts = store.getStore()?.contexts
  return contexts?.has(context.key) ? (contexts.get(context.key) as T) : context.defaultValue
}

/** The page's block-component loader (story 184), for `Blocks`; undefined outside a page render. */
export function blockComponentLoader(): BlockComponentLoader | undefined {
  return store.getStore()?.blockComponent
}

/** The markup the site gives every form without its own; undefined for none, and outside a page. */
export function sharedFormMarkup(): SharedFormMarkup | undefined {
  return store.getStore()?.formMarkup
}

/** The forms the page may draw (story 741); undefined outside a page render. */
export function formsInScope(): FormsInScope | undefined {
  return store.getStore()?.forms
}

/** Whether the page rendering is a back-office preview, which shows what visitors do not. */
export function isPreview(): boolean {
  return store.getStore()?.preview === true
}

/** Records what the page read from the shop: its items' tags, and whether all of it was fresh. */
export function noteCommerceRead(tags: readonly string[], complete: boolean): void {
  const reads = store.getStore()?.commerce
  if (!reads) return
  for (const tag of tags) reads.tags.add(tag)
  if (!complete) reads.incomplete = true
}

/** Records that the page depends on who is asking, so it is never shared. */
export function markPersonal(): void {
  const personal = store.getStore()?.personal
  if (personal) personal.value = true
}

/** The request's values for `cookies()` and `headers()`, which name themselves as `caller`. */
export function currentRequest(caller: string): RequestValues {
  const scope = within(caller)
  if (scope.email) throw new Error(`${caller} was called while ${NO_PAGE_IN_EMAIL}`)
  markPersonal()
  return scope.request ?? { headers: new Headers() }
}

/** The request's values without making the page personal, for code that already has. */
export function requestValues(): RequestValues | undefined {
  return store.getStore()?.request
}

/** The language of the page rendering, or null outside a page. */
export function currentCulture(): string | null {
  return store.getStore()?.page?.culture ?? null
}

/** The site's services for this render, built by the server for whoever is asking. */
/** The site's services in this render, or undefined where there are none. */
export function siteInScope(): unknown {
  return store.getStore()?.site?.()
}

export function currentSite(caller: string): unknown {
  const scope = within(caller)
  if (scope.email) throw new Error(`${caller} was called while ${NO_PAGE_IN_EMAIL}`)
  if (!scope.site) throw new Error(`${caller} has no site services in this render.`)
  return scope.site()
}

/** What the page's `generateMetadata` returned, when it has one. */
export function currentMetadata(): Metadata | undefined {
  return store.getStore()?.metadata?.value
}

/** Records that the page holds an island, so it links the island loader. */
export function markIslands(): void {
  const islands = store.getStore()?.islands
  if (islands) islands.used = true
}
