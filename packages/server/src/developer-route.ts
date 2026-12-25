/**
 * How a page's address was matched, and what a visitor there is sent (story 805), for the report of
 * a developer render: gathered from what decided each. docs/rendering.md, "How an address was answered".
 */
import {
  MIDDLEWARE_STAGES,
  type ReportMiddleware,
  type ReportRoute,
  type ReportVisitor,
} from '@crombolo/common'
import { ContentTypeRepository, type Db, LanguageRepository, type Workspace } from '@crombolo/data'
import {
  type CacheSettings,
  cacheControl,
  type DeveloperRenderResult,
  type Lifetime,
  type PublishedCache,
  type PublishedContent,
} from '@crombolo/render'
import { type AnyMiddleware, matches } from './middleware.ts'
import type { MiddlewareSet } from './site-middleware.ts'

/** Whether a published page's copies are shared, as a signed-out visitor's render of it said. */
export type PageSharing =
  | { status: 'unpublished' }
  | { status: 'membersOnly' }
  | { status: 'notRendered'; message?: string; location?: string }
  | {
      status: 'shared' | 'notShared'
      lifetime: Lifetime
      checkedWithoutRendering: boolean
      /** As the render names them, under the folder of its views. */
      memberFiles: string[]
      content: PublishedContent
    }

/** What a visitor is sent, from whether the page's copies are shared. Pure. */
export function visitorOf(
  sharing: PageSharing,
  caching: Pick<CacheSettings, 'checkFloor'>,
  redirect?: string,
): ReportVisitor {
  const none = { keptFor: null, memberFiles: [] }
  if (sharing.status === 'unpublished') return { status: 'unpublished', ...none }
  if (redirect !== undefined) return { status: 'redirected', ...none, location: redirect }
  if (sharing.status === 'membersOnly') return { status: 'membersOnly', ...none }
  if (sharing.status === 'notRendered')
    return sharing.location === undefined
      ? {
          status: 'notRendered',
          ...none,
          ...(sharing.message ? { message: sharing.message } : {}),
        }
      : { status: 'redirected', ...none, location: sharing.location }
  // Under the site's own folder, which a workspace's views are a copy of.
  const memberFiles = sharing.memberFiles.map((file) => file.replace(/^[^/]+/, 'components'))
  if (sharing.status === 'notShared') return { status: 'notShared', keptFor: null, memberFiles }
  const control = cacheControl(
    sharing.lifetime,
    sharing.checkedWithoutRendering ? undefined : caching.checkFloor,
  )
  return { status: 'shared', ...sentWith(control), memberFiles }
}

/** What a `Cache-Control` says of a shared copy; `max-age=0` is kept, and asked about each time. */
function sentWith(control: string | undefined): Pick<ReportVisitor, 'cacheControl' | 'keptFor'> {
  if (control === undefined) return { keptFor: null }
  const seconds = Number(/\b(?:s-maxage|max-age)=(\d+)/.exec(control)?.[1] ?? 0)
  return {
    cacheControl: control,
    keptFor: /\bno-store\b/.test(control) ? 0 : seconds || null,
  }
}

/** What a visitor is sent once the middleware that ran has had its say of the answer. Pure. */
export function sentAfter(
  visitor: ReportVisitor,
  said: { personal: boolean; cacheControl?: string },
): ReportVisitor {
  if (visitor.status !== 'shared') return visitor
  const { memberFiles } = visitor
  const own = said.cacheControl
  if (said.personal || (own && /\b(?:private|no-store)\b/.test(own)))
    return { status: 'notShared', keptFor: null, memberFiles }
  return own ? { status: 'shared', ...sentWith(own), memberFiles } : visitor
}

/**
 * The middleware of an address, in the chain's order: those that ran, and those whose matcher takes
 * a signed-out visitor's request for it and that did not. Pure.
 */
export function middlewareOf(
  chain: MiddlewareSet | undefined,
  ran: ReadonlySet<AnyMiddleware>,
  address: URL | undefined,
): ReportMiddleware[] {
  if (!chain) return []
  const visit = address && new Request(address)
  return MIDDLEWARE_STAGES.flatMap((stage) =>
    chain[stage].flatMap((one) => {
      const takes = () =>
        visit !== undefined &&
        (typeof one === 'function' || matches(one.matcher, visit, new URL(visit.url)))
      return ran.has(one) || takes() ? [{ name: one.name, stage, ran: ran.has(one) }] : []
    }),
  )
}

export interface RouteAsked {
  page: { content: PublishedContent; culture: string | null }
  result: DeveloperRenderResult
  /** Where the site is, for a page asked for by its key. */
  origin: string
  /** The address the page was asked for at: as it was typed, and as it was resolved. */
  asked?: { url: URL; host: string; pathname: string }
  chain: () => Promise<MiddlewareSet | undefined>
  ran: ReadonlySet<AnyMiddleware>
  sharing: (key: string, culture: string | null) => Promise<PageSharing>
  workspace?: Pick<Workspace, 'id' | 'key'>
}

export async function reportRoute(
  { db, cache, caching }: { db: Db; cache: PublishedCache; caching: CacheSettings },
  { page, result, origin, asked, chain, ran, sharing, workspace }: RouteAsked,
): Promise<ReportRoute> {
  const { content, culture } = page
  const own =
    content.url !== '#' && (await cache.byKey(content.key, culture)) !== undefined
      ? new URL(content.url, origin)
      : undefined
  const address = asked?.url ?? own
  const host = asked?.host ?? own?.host ?? ''
  const pathname = asked?.pathname ?? own?.pathname
  const found = pathname === undefined ? undefined : await cache.resolve(host, pathname)
  const here = found?.content.key === content.key ? found : undefined
  // As this page was drawn; one with no language of its own is in its address's.
  const code =
    culture ??
    here?.culture ??
    (await (pathname === undefined
      ? cache.snapshot().then(({ defaultCulture }) => defaultCulture)
      : cache.cultureFor(host, pathname)))
  const alias = content.contentType.alias
  const [domain, language, names, set, shared] = await Promise.all([
    pathname === undefined ? undefined : cache.domainFor(host, pathname),
    code ? new LanguageRepository(db).byIso(code) : undefined,
    new ContentTypeRepository(db, {
      ...(workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {}),
    }).namesByAlias([alias]),
    chain().catch((error: unknown) => error as Error),
    sharing(content.key, here?.culture ?? culture),
  ])
  return {
    address: address ? decoded(address.pathname) : null,
    domain: domain ?? null,
    language: code ? { code, name: language?.cultureName ?? code } : null,
    typeName: names.get(alias) ?? null,
    template: result.drawn?.template ?? null,
    middleware: set instanceof Error ? [] : middlewareOf(set, ran, address),
    ...(set instanceof Error ? { middlewareError: set.message } : {}),
    visitor: visitorOf(shared, caching, here?.redirect),
  }
}

function decoded(pathname: string): string {
  try {
    return decodeURI(pathname)
  } catch {
    return pathname
  }
}
