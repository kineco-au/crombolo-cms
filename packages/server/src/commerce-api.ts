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
import { read, routeTable, write } from './route-table.ts'

export interface CommerceApiOptions {
  commerce: CommerceConnector | null
  /** The culture the editor works in, for prices and titles. */
  culture?: string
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
])

/** Answers a picker's call, or undefined for a path that is not one. */
export async function handleCommerceApi(
  request: Request,
  path: string,
  principal: Principal,
  options: CommerceApiOptions,
): Promise<Response | undefined> {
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
