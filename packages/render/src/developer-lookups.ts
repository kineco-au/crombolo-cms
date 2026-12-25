/**
 * What `site()` answers in a developer render (story 804): the same services, each read of them
 * timed for the component that makes it. docs/rendering.md, "What a page cost to draw".
 */
import { timedLookup } from './developer-render.ts'
import type { SiteCarts, SiteServices } from './site.ts'

type Service = 'commerce' | 'media' | 'members' | 'jobs' | 'content'

/** The reads: what writes or sends is no lookup, and `prime` is the renderer's own. */
const READS: { [S in Service]: ReadonlyArray<keyof SiteServices[S]> } = {
  commerce: ['products', 'collection', 'cartPath', 'productUrl', 'listing', 'customer', 'search'],
  media: ['get', 'children'],
  members: ['me', 'get', 'byEmail', 'byUsername', 'list'],
  jobs: ['status'],
  content: ['get', 'children'],
}
const CART_READS: ReadonlyArray<keyof SiteCarts> = ['get']

type Call = (...args: unknown[]) => unknown

const timed =
  (kind: 'site' | 'query', name: string, of: object, call: Call): Call =>
  (...args) =>
    timedLookup({ kind, name, args }, () => Reflect.apply(call, of, args))

function timedReads<T extends object>(name: string, service: T, reads: readonly PropertyKey[]): T {
  return new Proxy(service, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target)
      if (typeof value === 'function' && reads.includes(property))
        return timed('site', `${name}.${String(property)}`, target, value as Call)
      return name === 'commerce' && property === 'carts' && value
        ? timedReads('commerce.carts', value, CART_READS)
        : value
    },
  })
}

/** A copy, as the site's own is frozen. */
const timedQueries = (queries: object) =>
  Object.fromEntries(
    Object.entries(queries).map(([module, all]) => [
      module,
      Object.fromEntries(
        Object.entries(all as Record<string, unknown>).map(([name, query]) => [
          name,
          typeof query === 'function'
            ? timed('query', `${module}.${name}`, all, query as Call)
            : query,
        ]),
      ),
    ]),
  )

export const timedServices = (services: SiteServices): SiteServices =>
  new Proxy(services, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target)
      if (property === 'queries' && value) return timedQueries(value)
      return typeof property === 'string' && Object.hasOwn(READS, property) && value
        ? timedReads(property, value, READS[property as Service])
        : value
    },
  })
