/**
 * The site's own services, acting as whoever the page is rendering for
 * (story 206). Each returns a `Result`; a component ends the chain with
 * `unwrap()`. Reading anything personal makes the page personal.
 */
import {
  type Cart,
  type CartLineInput,
  type CartLineUpdate,
  type Collection,
  type CollectionReference,
  type CommercePage,
  type CommerceRef,
  type CommerceSort,
  type Customer,
  Outcome,
  type Product,
  type ProductReference,
  type Result,
} from '@crombolo/core'
import type { Listing } from './commerce-listing.ts'
import { currentSite, siteInScope } from './context.ts'
import { timedServices } from './developer-lookups.ts'
import { isDeveloperRender } from './developer-render.ts'
import type { PublishedMedia } from './media.ts'
import type { RequestMember } from './model.ts'
import type { SiteEntries } from './site-entries.ts'
import type { SiteEmail, SiteExtension, SiteHttp } from './site-sends.ts'
import type { CommerceLookup } from './values.ts'

/** Media this visitor may read; anything else answers `notFound`, as `/media/` does. */
export interface SiteMedia {
  get(key: string): Promise<Result<PublishedMedia, 404>>
  /** A folder's items this visitor may read, in their order. */
  children(folderKey: string): Promise<Result<PublishedMedia[], 404>>
}

/** Who a named query runs for (story 189). */
export interface QueryCaller {
  /** The signed-in member, if any; asking makes the page personal. */
  member(): Promise<
    Pick<RequestMember, 'key' | 'name' | 'username' | 'email' | 'roles'> | undefined
  >
  /** The signed-in back-office user, on a staff screen's route (story 431); undefined for a member or a visitor. */
  user(): Promise<QueryUser | undefined>
  /** The language the page renders in, when there is a page. */
  locale: string | null
}

/** A back-office user, as a query sees them: their groups by alias. */
export interface QueryUser {
  key: string
  name: string
  email: string
  groups: string[]
}

/**
 * A named query: `db` is the site's own tables and `caller` who is asking; the
 * rest are what `site().queries.<module>.<name>(…)` is called with.
 */
// biome-ignore lint/suspicious/noExplicitAny: any handle, any arguments, any result
export type NamedQuery = (db: any, caller: QueryCaller, ...args: any[]) => any

type Bound<F> = F extends (db: never, caller: QueryCaller, ...args: infer A) => infer R
  ? (...args: A) => Promise<Awaited<R>>
  : never

/** The modules `queries` lists, as `site().queries` calls them. */
export type QueriesOf<M> = {
  readonly [K in keyof M]: { readonly [N in keyof M[K]]: Bound<M[K][N]> }
}

/**
 * Where a site registers its config's types, so `site().queries` is typed:
 * `declare module '@crombolo/crombolo/server' { interface Register { queries: typeof queries } }`.
 */
// biome-ignore lint/suspicious/noEmptyInterface: filled by the site's declaration
export interface Register {}

/** The site's named queries (story 189), typed from what `Register` says the config lists. */
export type SiteQueries = Register extends { queries: infer Q }
  ? QueriesOf<Q>
  : {
      readonly [module: string]: {
        // biome-ignore lint/suspicious/noExplicitAny: untyped until the site registers its queries
        readonly [query: string]: (...args: any[]) => Promise<Result<any>>
      }
    }

/** A member as the site's code reads one (story 207): the properties the caller may see. */
export interface SiteMember {
  key: string
  /** Their member type's alias. */
  type: string
  name: string
  username: string
  email: string
  /** Group names. */
  groups: readonly string[]
  approved: boolean
  properties: Readonly<Record<string, unknown>>
}

/** Which members to list; `after` is the last page's `next`. */
export interface SiteMemberQuery {
  group?: string
  /** A member type's alias. */
  type?: string
  approved?: boolean
  /** Found in their name, username or e-mail. */
  text?: string
  /** Made or saved since. */
  since?: Date
  after?: string
  /** How many at once: 100, and at most 500. */
  take?: number
}

/** A change to a member: what is given, the rest kept. A property set to null is cleared. */
export interface SiteMemberChange {
  name?: string
  email?: string
  properties?: Readonly<Record<string, unknown>>
}

/** A new member (story 726): an e-mail address, and the rest from it when not given. */
export interface SiteMemberInput {
  email: string
  /** Their sign-in name: their e-mail address when not given. */
  username?: string
  /** Their sign-in name when not given. */
  name?: string
  /** Held to the site's password rules; without one they cannot sign in until they set one. */
  password?: string
  /** A member type's alias: the one the site registers visitors as when not given. */
  type?: string
  /**
   * What the type asks of them, by property: those a member may change themselves, as `update`
   * takes them. Given any, what the type makes mandatory must be among them.
   */
  properties?: Readonly<Record<string, unknown>>
}

/** A member just registered. */
export interface SiteMemberMade {
  key: string
  name: string
  email: string
  username: string
}

/**
 * Members, acting as whoever is asking: a member reaches their own record only,
 * and a job or an event handler is the API user `members.actAs` names.
 */
export interface SiteMembers {
  /**
   * Story 726: registers a member, as a sign-up form does: from an action, a route, a job or
   * an event, whoever is asking. Refused for an e-mail address or a sign-in name taken.
   */
  register(input: SiteMemberInput): Promise<Result<SiteMemberMade, 403 | 422>>
  /** The signed-in member. */
  me(): Promise<Result<SiteMember, 403>>
  get(key: string): Promise<Result<SiteMember, 403 | 404>>
  byEmail(email: string): Promise<Result<SiteMember, 403 | 404>>
  byUsername(username: string): Promise<Result<SiteMember, 403 | 404>>
  list(
    query?: SiteMemberQuery,
  ): Promise<Result<{ items: SiteMember[]; next: string | null }, 400 | 403>>
  update(
    key: string,
    change: SiteMemberChange,
  ): Promise<Result<{ key: string }, 400 | 403 | 404 | 422>>
  addToGroups(key: string, groups: readonly string[]): Promise<Result<{ key: string }, 403 | 404>>
  removeFromGroups(
    key: string,
    groups: readonly string[],
  ): Promise<Result<{ key: string }, 403 | 404>>
  /** For good: members have no recycle bin. Never as the member themselves. */
  delete(key: string): Promise<Result<{ key: string }, 403 | 404>>
}

/** A background job as the site's code reads it (story 187). */
export interface SiteJobStatus {
  id: string
  name: string
  state: 'queued' | 'running' | 'succeeded' | 'failed'
  attempts: number
  progress: { done: number; total?: number; note?: string } | null
  error: string | null
  queuedBy: string | null
  createdAt: string
  finishedAt: string | null
}

/** The site's background jobs: queue one by `module.export`, and read how one is going. */
export interface SiteJobs {
  enqueue(name: string, payload?: unknown): Promise<string>
  status(id: string): Promise<SiteJobStatus | undefined>
}

/**
 * A page as the site's code reads and writes it (story 298): its values by
 * alias, and by culture for a property that varies, `{ title: { 'en-GB': 'Hi' } }`.
 */
export interface SiteDocument {
  key: string
  /** Its content type's alias. */
  contentType: string
  parent: string | null
  /** Its name, or its name in each culture where the type varies. */
  name: string | Readonly<Record<string, string>>
  values: Readonly<Record<string, unknown>>
  /** Whether it, or any of its cultures, is published. */
  published: boolean
}

/** What a new page is: where, of what type, and its name and values. */
export interface SiteDocumentInput {
  parent: string | null
  /** The content type's alias. */
  contentType: string
  name: string
  /** The culture `name`, and any plain value of a varying property, are in. */
  culture?: string
  values?: Readonly<Record<string, unknown>>
}

/** A change to a page: a new name, and the values given; the rest stay. */
export interface SiteDocumentChange {
  name?: string
  culture?: string
  values?: Readonly<Record<string, unknown>>
}

type ContentWrite = Promise<Result<{ key: string }, 400 | 403 | 404 | 422>>

/**
 * Pages, as the API user the config's `content.actAs` names: its permissions
 * bound what this may do, and every change is audited as it. Writes happen in
 * an action, a route, a job or an event handler; a page render only reads.
 */
export interface SiteContent {
  /** The page as last saved. */
  get(key: string): Promise<Result<SiteDocument, 403 | 404>>
  /** A page's children as last saved, in order; `null` for the top level. */
  children(key: string | null): Promise<Result<SiteDocument[], 403 | 404>>
  create(input: SiteDocumentInput): ContentWrite
  update(key: string, change: SiteDocumentChange): ContentWrite
  /** Publishes it, or some of its cultures; a workflow may hold it for approval. */
  publish(key: string, options?: { cultures?: string[] }): ContentWrite
  unpublish(key: string, options?: { cultures?: string[] }): ContentWrite
  /** To the recycle bin. */
  delete(key: string): ContentWrite
}

/** A content event as the config's `events` handlers receive it (story 298). */
export interface SiteContentEvent {
  /** As webhooks name it: `Crombolo.ContentPublish`. */
  alias: string
  /** The page it is about. */
  key: string
  /** Its content type's alias, when it is still there to say. */
  contentType: string | null
  /** The cultures it was about, when it was about some. */
  cultures: string[] | null
  /** Who made the change. */
  actor: { kind: string; name: string }
}

/**
 * The site's shop (story 568), read through each node's product cache. A product
 * not for sale, gone, or unreadable while the shop is down is left out, and a page
 * missing one is not kept. With no shop named, there are none.
 */
export interface SiteCommerce {
  /** The products named, in their order; a handle alone names one. */
  products(refs: readonly (ProductReference | CommerceRef | string)[]): Promise<Product[]>
  /**
   * Asks the shop once for every product named, for the page being drawn, so
   * `products()` answers from that (story 567). The renderer calls it.
   */
  prime(refs: readonly ProductReference[]): Promise<void>
  /** A collection and a page of its products, in the order and size its reference gives. */
  collection(
    ref: CollectionReference | CommerceRef | string | null | undefined,
    options?: { first?: number; after?: string; sort?: CommerceSort },
  ): Promise<{ collection: Collection; products: CommercePage<Product> } | null>
  /** The shop's carts, for `cart()` (story 572); null with no shop. */
  carts: SiteCarts | null
  /** The address of the first published Cart page in the page's language, or null. */
  cartPath(): Promise<string | null>
  /**
   * A product's one address (story 570): its handle beneath the first published Product
   * catalogue in tree order, in the page's language; null with no catalogue.
   */
  productUrl(product: { handle: string }): Promise<string | null>
  /**
   * A collection's listing (story 571): a page of products, the filters the shop offers
   * for it, the sort and the next page, as the page's address chooses them. The first
   * listing on a page reads the address; a page whose address chooses nothing is shared.
   */
  listing(
    ref: CollectionReference | CommerceRef | string | null | undefined,
    options?: { first?: number },
  ): Promise<Listing | null>
  /**
   * The customer signed in through the shop (story 573): their name, e-mail, orders and
   * addresses, read from the shop each time and never kept; null for anyone else.
   * Reading it makes the page personal.
   */
  customer(): Promise<Customer | null>
  /** Products for words, the address's `q` when none are given, with the same filters. */
  search(text?: string, options?: { first?: number }): Promise<Listing>
}

/** The connector's cart calls, in the page's culture and for the visitor asking. */
export interface SiteCarts {
  /** The one cookie the cart's id is kept in. */
  cookie: { name: string; secure: boolean }
  create(lines: CartLineInput[]): Promise<Cart>
  get(id: string): Promise<Cart | null>
  add(id: string, lines: CartLineInput[]): Promise<Cart | null>
  update(id: string, lines: CartLineUpdate[]): Promise<Cart | null>
  remove(id: string, lineIds: string[]): Promise<Cart | null>
  discount(id: string, codes: string[]): Promise<Cart | null>
}

export interface SiteServices {
  commerce: SiteCommerce
  media: SiteMedia
  queries: SiteQueries
  members: SiteMembers
  jobs: SiteJobs
  content: SiteContent
  entries: SiteEntries
  email: SiteEmail
  http: SiteHttp
  /** An extension's functions (story 750), by its id. */
  extension(id: string): SiteExtension
}

/** The site's services as the visitor; only while a page renders. */
export function site(): SiteServices {
  const services = currentSite('site()') as SiteServices
  return isDeveloperRender() ? timedServices(services) : services
}

/** A slot not filled yet: every call answers `notFound`, saying what is missing. */
export function unavailableServices<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_target, property) =>
      typeof property === 'string' && property !== 'then'
        ? async () => Outcome.notFound(`site().${name}.${property} is not available on this site.`)
        : undefined,
  })
}

/**
 * The shop as a value reads it (story 567): the site's in the page being drawn,
 * none outside one, so a value context shared by every render reads each render's own.
 */
export const SCOPE_COMMERCE: CommerceLookup = {
  products: (refs) => scopeCommerce()?.products(refs) ?? Promise.resolve([]),
  collection: (ref) => scopeCommerce()?.collection(ref) ?? Promise.resolve(null),
}

const scopeCommerce = () => (siteInScope() as SiteServices | undefined)?.commerce
