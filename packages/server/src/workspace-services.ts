/**
 * The site's services in a workspace's own process (story 717): `site()` and `cart()` for a
 * page rendered there. Media and the shop's listings are answered in the process; every
 * other call goes to the node, which makes it with the services it built for the request.
 * docs/workspaces.md, "A process of its own".
 */

import type { InterceptedOperation, InterceptPlace } from '@crombolo/common'
import { isOutcome, Outcome, type OutcomeStatus, ok } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import {
  answerInterceptionAsk,
  askedInterceptionScope,
  carried,
  carriedEntry,
  carriedSend,
  type DrawEmail,
  type EntriesPort,
  type ExtensionFieldsPort,
  entriesPortOf,
  type InterceptionAsk,
  inScratch,
  markPersonal,
  type PublishedCache,
  type RequestMember,
  type RequestValues,
  type SendsPort,
  type SiteCarts,
  type SiteCommerce,
  type SiteContent,
  type SiteJobs,
  type SiteMembers,
  type SiteQueries,
  type SiteServices,
  scratchScope,
  sendsPortOf,
  servicesScope,
} from '@crombolo/render'
import type { CommerceCache } from './commerce-cache.ts'
import { siteCommerce } from './commerce-site.ts'
import type { PostEntries } from './form-posts.ts'
import { createSiteServices } from './site-services.ts'

/** What of the site's services a process is told as it starts: names and plain values. */
export interface ServicesInit {
  /** Each of `site().queries`' modules, with its queries' names. */
  queries: Record<string, string[]>
  shop?: { markets: Record<string, string>; cookie: SiteCarts['cookie'] }
}

/** One call, as it crosses: the service, what is asked of it, and with what. */
export interface ServiceCall {
  path: string[]
  args: unknown[]
  /** Story 726: made inside a wrapped action, whose writes are the visit's scratch store's. */
  scratch?: true
}

export type ServiceAnswer = { personal: boolean } & (
  | { kind: 'ok' | 'value'; value: unknown }
  | {
      kind: 'outcome'
      status: OutcomeStatus
      message?: string
      errors: Outcome['errors']
      location?: string
      /** Thrown rather than answered, as a refused job is (story 733). */
      thrown?: true
    }
  | { kind: 'error'; message: string }
)

type ShopReads = Pick<CommerceCache, 'products' | 'collection' | 'find'>
type Methods<T> = Record<keyof T, true>

/** What a process may ask of each service; a query's module and name are the site's own. */
const CALLS = {
  members: {
    register: true,
    me: true,
    get: true,
    byEmail: true,
    byUsername: true,
    list: true,
    update: true,
    addToGroups: true,
    removeFromGroups: true,
    delete: true,
  } satisfies Methods<SiteMembers>,
  jobs: { enqueue: true, status: true } satisfies Methods<SiteJobs>,
  content: {
    get: true,
    children: true,
    create: true,
    update: true,
    publish: true,
    unpublish: true,
    delete: true,
  } satisfies Methods<SiteContent>,
  carts: {
    create: true,
    get: true,
    add: true,
    update: true,
    remove: true,
    discount: true,
  } satisfies Methods<Omit<SiteCarts, 'cookie'>>,
  shop: { products: true, collection: true, find: true } satisfies Methods<ShopReads>,
  customer: { get: true },
} as const

type Service = keyof typeof CALLS
// biome-ignore lint/suspicious/noExplicitAny: a call by name, its arguments as they crossed
type Call = (...args: any[]) => unknown

function methodOf(
  services: SiteServices | undefined,
  shop: ShopReads | null,
  path: readonly string[],
): Call | undefined {
  const [service = '', name = '', query = ''] = path
  if (!services) return undefined
  if (service === ENTRIES_SERVICE)
    return name === 'store' ? entriesPortOf(services.entries) : undefined
  if (service === SENDS_SERVICE) return name === 'ask' ? sendsPortOf(services.email) : undefined
  if (service === 'queries') {
    const modules = services.queries as Record<string, Record<string, Call>>
    const module = Object.hasOwn(modules, name) ? modules[name] : undefined
    return module && Object.hasOwn(module, query) ? module[query] : undefined
  }
  if (!Object.hasOwn(CALLS, service) || !Object.hasOwn(CALLS[service as Service], name))
    return undefined
  if (service === 'customer') return () => services.commerce.customer()
  const target = service === 'shop' ? shop : service === 'carts' ? services.commerce.carts : null
  const from = (target ?? services[service as 'members' | 'jobs' | 'content']) as
    | Record<string, Call>
    | undefined
  return from?.[name]?.bind(from)
}

const POST_ENTRIES_SERVICE = 'crombolo:post-entries'

const postEntryCall = (
  entries: PostEntries | undefined,
  [service, name]: readonly string[],
): Call | undefined =>
  entries && service === POST_ENTRIES_SERVICE && (name === 'full' || name === 'keep')
    ? entries[name]
    : undefined

const EXTENSION_FIELDS_SERVICE = 'crombolo:extension-fields'

const extensionFieldCall = (
  { extensionFields, staff }: { extensionFields?: ExtensionFieldsPort; staff?: () => unknown },
  [service, name]: readonly string[],
): Call | undefined => {
  if (service !== EXTENSION_FIELDS_SERVICE) return undefined
  if (name === 'staff') return () => staff?.() ?? false
  return name === 'ready' || name === 'draw' || name === 'check'
    ? extensionFields?.[name]
    : undefined
}

/** The extensions' fields for a process, which runs no extension: the node draws and checks each. */
export function processExtensionFields(
  ask: (call: ServiceCall) => Promise<ServiceAnswer>,
): ExtensionFieldsPort {
  const call =
    (name: keyof ExtensionFieldsPort) =>
    async (...args: unknown[]) =>
      read(await ask({ path: [EXTENSION_FIELDS_SERVICE, name], args })) as never
  return { ready: call('ready'), draw: call('draw'), check: call('check') }
}

/** Whether whoever asks for the page is signed in to the back office, which the node knows. */
export const askStaff = async (
  ask: (call: ServiceCall) => Promise<ServiceAnswer>,
): Promise<boolean> =>
  read(await ask({ path: [EXTENSION_FIELDS_SERVICE, 'staff'], args: [] })) === true

/** What an action's post in a process keeps its entry through: the node that took the post. */
export const processPostEntries = (
  ask: (call: ServiceCall) => Promise<ServiceAnswer>,
): PostEntries => ({
  full: async (asked) =>
    read(await ask({ path: [POST_ENTRIES_SERVICE, 'full'], args: [asked] })) as boolean,
  keep: async (asked) =>
    read(
      await ask({ path: [POST_ENTRIES_SERVICE, 'keep'], args: [await carried(asked)] }),
    ) as Awaited<ReturnType<PostEntries['keep']>>,
})

/** Makes one call on the node, in the request's own scope, and says how it went. */
export async function answerService(
  options: {
    /** The request's own services; none for a page rendered without them. */
    site: (() => SiteServices) | undefined
    /** What draws and checks the fields of forms its extensions make (story 750). */
    extensionFields?: ExtensionFieldsPort
    staff?: () => Promise<boolean>
    shop: ShopReads | null
    /** Story 742: what the entry of the post being run is kept through. */
    entries?: PostEntries
    culture: string | null
    url: string
    request: RequestValues
  },
  call: ServiceCall,
): Promise<ServiceAnswer> {
  const { culture, url, request } = options
  const personal = { value: false }
  // Story 727: the process asks of the place it runs at, which the node's scope knows.
  if (call.path[0] === INTERCEPTION_SERVICE && isInterceptionAsk(call.path[1]))
    try {
      return {
        kind: 'value',
        value: await answerInterceptionAsk(call.path[1], call.args),
        personal: false,
      }
    } catch (error) {
      return {
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
        personal: false,
      }
    }
  try {
    const value = await servicesScope({ culture, url, request, personal }, async () => {
      const method =
        postEntryCall(options.entries, call.path) ??
        extensionFieldCall(options, call.path) ??
        methodOf(options.site?.(), options.shop, call.path)
      if (!method) throw new Error(`site().${call.path.join('.')} is not one of its services.`)
      return call.scratch ? scratchScope(() => method(...call.args)) : method(...call.args)
    })
    const said = { personal: personal.value }
    if (isOutcome(value)) return { ...outcomeAnswer(value), ...said }
    if (isOkResult(value)) return { kind: 'ok', value: value.value, ...said }
    return { kind: 'value', value, ...said }
  } catch (error) {
    if (isOutcome(error)) return { ...outcomeAnswer(error), thrown: true, personal: personal.value }
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
      personal: personal.value,
    }
  }
}

const outcomeAnswer = (value: Outcome) => ({
  kind: 'outcome' as const,
  status: value.status,
  errors: value.errors,
  ...(value.message === undefined ? {} : { message: value.message }),
  ...(value.location === undefined ? {} : { location: value.location }),
})

/** Story 743: the path an entry is kept on, laid out by the process that was handed it. */
const ENTRIES_SERVICE = 'entries'

/** Story 746: the path what a process's code asks to send is held on. */
const SENDS_SERVICE = 'crombolo:sends'

/** The path a process's questions of its place are asked on: never one of `site()`'s. */
const INTERCEPTION_SERVICE = 'crombolo:interception'

const isInterceptionAsk = (name: unknown): name is InterceptionAsk =>
  name === 'facts' || name === 'site' || name === 'failed' || name === 'scratch'

/**
 * Story 727: the scope a process runs a render or an action in, its questions of the place
 * asked of the node with `ask`.
 */
export function processInterceptionScope(
  place: InterceptPlace,
  intercepted: InterceptedOperation[],
  siteRule: boolean,
  ask: (call: ServiceCall) => Promise<ServiceAnswer>,
) {
  return askedInterceptionScope(place, intercepted, siteRule, async (asked, args) =>
    read(await ask({ path: [INTERCEPTION_SERVICE, asked], args })),
  )
}

/** A result made by any copy of the module: the site's code may bring its own. */
const isOkResult = (value: unknown): value is { value: unknown } =>
  typeof value === 'object' &&
  value !== null &&
  (value as { ok?: unknown }).ok === true &&
  typeof (value as { unwrap?: unknown }).unwrap === 'function'

function read(answer: ServiceAnswer): unknown {
  if (answer.personal) markPersonal()
  if (answer.kind === 'error') throw new Error(answer.message)
  if (answer.kind !== 'outcome') return answer.kind === 'ok' ? ok(answer.value) : answer.value
  const { status, message, errors, location } = answer
  const outcome = Outcome.of(status, { message, errors, location })
  if (answer.thrown) throw outcome
  return outcome
}

/** The process's `site()` for a page, `ask` taking a call to the node. */
export function createProcessServices(options: {
  db: Db
  cache: PublishedCache
  init: ServicesInit
}) {
  const { db, cache, init } = options
  return (
    member: RequestMember | undefined,
    ask: (call: ServiceCall) => Promise<ServiceAnswer>,
    /** Draws an e-mail's template in the workspace's own views. */
    drawEmail?: DrawEmail,
  ): (() => SiteServices) => {
    const call =
      (...path: string[]) =>
      async (...args: unknown[]) =>
        read(await ask({ path, args, ...(inScratch() ? { scratch: true as const } : {}) }))
    const service = <T>(name: Service) =>
      Object.fromEntries(Object.keys(CALLS[name]).map((key) => [key, call(name, key)])) as T
    const queries = Object.fromEntries(
      Object.entries(init.queries).map(([module, names]) => [
        module,
        Object.fromEntries(names.map((name) => [name, call('queries', module, name)])),
      ]),
    ) as SiteQueries
    const commerce: SiteCommerce = siteCommerce(
      init.shop ? service<ShopReads>('shop') : null,
      init.shop
        ? { ...service<Omit<SiteCarts, 'cookie'>>('carts'), cookie: init.shop.cookie }
        : null,
      cache,
      init.shop?.markets,
      undefined,
      { customer: call('customer', 'get') as SiteCommerce['customer'] },
    )
    return createSiteServices({
      db,
      cache,
      commerce,
      queries: () => queries,
      jobs: () => service<SiteJobs>('jobs'),
      members: () => service<SiteMembers>('members'),
      content: service<SiteContent>('content'),
      entries: async (asked) =>
        (await call(ENTRIES_SERVICE, 'store')(await carriedEntry(asked))) as Awaited<
          ReturnType<EntriesPort>
        >,
      sends: async (asked) =>
        (await call(SENDS_SERVICE, 'ask')(await carriedSend(asked))) as Awaited<
          ReturnType<SendsPort>
        >,
      ...(drawEmail ? { drawEmail } : {}),
    })(member)
  }
}

/** The names of the site's queries, for a process to offer the same. */
export const queryNames = (
  queries: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(queries).map(([module, all]) => [
      module,
      Object.keys(all).filter((name) => typeof all[name] === 'function'),
    ]),
  )
