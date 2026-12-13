/**
 * `<backoffice>/crombolo/api/commerce/…` (story 566): what the product and
 * collection pickers ask the site's commerce platform, through the bounded
 * connector. For a signed-in user who may edit pages. Busy is a 503 with
 * `Retry-After`; another failure a problem naming the platform. Outside the
 * contract. docs/commerce.md, "Pickers".
 */
import { hasSection, type Principal } from '@crombolo/api-management'
import {
  type CommerceConnector,
  CommerceError,
  type CommerceKind,
  type CommerceRef,
} from '@crombolo/core'
import type { Db } from '@crombolo/data'
import {
  commerceReferences,
  commerceStatus,
  commerceUsedOn,
  commerceWebhookAddress,
  forgetCommerceAnswer,
} from './commerce-health.ts'
import { read, routeTable, write } from './route-table.ts'

export interface CommerceApiOptions {
  commerce: CommerceConnector | null
  /** The culture the editor works in, for prices and titles. */
  culture?: string
  /** For Settings, Commerce and "Used on" (story 574). */
  db?: Db
  /** The site's public address, which the shop's notices are sent to. */
  applicationUrl?: string
}

interface Call {
  request: Request
  principal: Principal
  options: CommerceApiOptions
  connector: CommerceConnector
}

const KINDS: readonly CommerceKind[] = ['product', 'collection']
const PAGE = 20

/** An error as the picker reads it: busy with when to ask again, or what failed. */
export function commerceProblem(error: unknown): Response {
  if (error instanceof CommerceError && error.busy) {
    const seconds = Math.max(1, Math.ceil((error.retryAfterMs ?? 1000) / 1000))
    return Response.json(
      { busy: true, message: 'The shop is busy.', retryAfter: seconds },
      { status: 503, headers: { 'retry-after': String(seconds) } },
    )
  }
  const platform = error instanceof CommerceError ? error.platform : 'The shop'
  return Response.json({ busy: false, message: `${platform} is not answering.` }, { status: 502 })
}

const answered = async (run: () => Promise<unknown>): Promise<Response> => {
  try {
    return Response.json(await run())
  } catch (error) {
    return commerceProblem(error)
  }
}

const callFor = ({ options, request }: Call) => ({
  context: { culture: options.culture ?? '' },
  signal: request.signal,
})

const refsOf = (body: unknown): CommerceRef[] | undefined => {
  const items = (body as { items?: unknown } | null)?.items
  if (!Array.isArray(items) || items.length > 100) return undefined
  const refs: CommerceRef[] = []
  for (const item of items) {
    const { kind, id, handle } = (item ?? {}) as Record<string, unknown>
    if (!KINDS.includes(kind as CommerceKind)) return undefined
    if (typeof id !== 'string' && typeof handle !== 'string') return undefined
    refs.push({
      kind: kind as CommerceKind,
      ...(typeof id === 'string' && id ? { id } : {}),
      ...(typeof handle === 'string' && handle ? { handle } : {}),
    })
  }
  return refs
}

const routes = routeTable<Call>([
  read('', async ({ connector }) => Response.json({ platform: connector.name })),
  read('search', async (call) => {
    const url = new URL(call.request.url)
    const kind = url.searchParams.get('kind')
    if (kind !== null && !KINDS.includes(kind as CommerceKind))
      return Response.json({ message: 'kind is product or collection.' }, { status: 400 })
    const collection = url.searchParams.get('collection') || undefined
    const after = url.searchParams.get('after') || undefined
    return answered(() =>
      call.connector.search(
        url.searchParams.get('q') ?? '',
        {
          first: PAGE,
          ...(after ? { after } : {}),
          ...(kind ? { kinds: [kind as CommerceKind] } : {}),
          ...(collection ? { collection } : {}),
        },
        callFor(call),
      ),
    )
  }),
  // A POST so a long list of references fits; it changes nothing.
  write('POST', 'items', 'allowed', async (call) => {
    const refs = refsOf(await call.request.json().catch(() => null))
    if (!refs)
      return Response.json(
        { message: 'items is a list of at most 100 { kind, id, handle }.' },
        { status: 400 },
      )
    return answered(async () => ({ items: await call.connector.items(refs, callFor(call)) }))
  }),
  // Story 574: the pages holding each item, for the picker; it changes nothing.
  write('POST', 'used-on', 'allowed', async (call) => {
    const refs = refsOf(await call.request.json().catch(() => null))
    if (!refs || !call.options.db)
      return Response.json(
        { message: 'items is a list of at most 100 { kind, id, handle }.' },
        { status: 400 },
      )
    return Response.json({ items: await commerceUsedOn(call.options.db, refs) })
  }),
])

const settingsRoutes = routeTable<Call>([
  read('references', async (call) => {
    const again = new URL(call.request.url).searchParams.get('fresh') === 'true'
    try {
      return Response.json(
        await commerceReferences(call.options.db as Db, call.connector, { again }),
      )
    } catch (error) {
      return commerceProblem(error)
    }
  }),
  write('POST', 'webhooks/subscribe', 'allowed', async (call) => {
    const address = commerceWebhookAddress(call.options.applicationUrl)
    if (!address)
      return Response.json(
        {
          message:
            "The site's public address is not set, so the shop cannot be told where to send its changes.",
        },
        { status: 409 },
      )
    if (!call.connector.subscribeWebhooks)
      return Response.json(
        {
          message: `${call.connector.name} is set up in the shop: send its changes to ${address}.`,
        },
        { status: 409 },
      )
    try {
      const topics = await call.connector.subscribeWebhooks(address, {
        signal: call.request.signal,
      })
      await forgetCommerceAnswer(call.options.db as Db, 'webhooks')
      return Response.json({ address, topics })
    } catch (error) {
      return commerceProblem(error)
    }
  }),
])

const mayUseSettings = (principal: Principal) =>
  principal.isAdmin || hasSection(principal, 'settings')

/** Answers a picker's call, or undefined for a path that is not one. */
export async function handleCommerceApi(
  request: Request,
  path: string,
  principal: Principal,
  options: CommerceApiOptions,
): Promise<Response | undefined> {
  const trimmed = path.replace(/^\/+/, '')
  if (trimmed === 'status' || trimmed === 'references' || trimmed === 'webhooks/subscribe') {
    if (!mayUseSettings(principal) || !options.db) return new Response('Forbidden', { status: 403 })
    if (trimmed === 'status') {
      if (request.method !== 'GET')
        return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET' } })
      return Response.json(
        await commerceStatus(options.db, options.commerce, options.applicationUrl),
      )
    }
    if (!options.commerce)
      return Response.json({ message: 'This site sells through no shop.' }, { status: 404 })
    return settingsRoutes.handle(request, path, {
      request,
      principal,
      options,
      connector: options.commerce,
    })
  }
  if (!principal.isAdmin && !hasSection(principal, 'pages'))
    return new Response('Forbidden', { status: 403 })
  if (!options.commerce)
    return Response.json({ message: 'This site sells through no shop.' }, { status: 404 })
  return routes.handle(request, path, {
    request,
    principal,
    options,
    connector: options.commerce,
  })
}
