import { PER_PAGE, type SearchAnswer } from '@/lib/answers'
import { crombolo } from '@/lib/crombolo'

/** No results, marked so, while the site's search is not answering: the API's 503. */
const whileDown = (error: unknown): SearchAnswer['results'] => {
  if ((error as { status?: number }).status === 503)
    return { total: 0, items: [], unavailable: true }
  throw error
}

/**
 * The pages matching `?q=` at `?page=`, for `<SearchResults>`, and on the first page the shop's
 * products for the same words (story 576): site search holds pages. Never kept.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const query = (params.get('q') ?? '').trim()
  const at = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const [results, products] = query
    ? await Promise.all([
        crombolo.fresh
          .search(query, { skip: (at - 1) * PER_PAGE, take: PER_PAGE })
          .catch(whileDown),
        at === 1 ? crombolo.fresh.client.productSearch(query, { first: 6 }) : undefined,
      ])
    : [{ total: 0, items: [] }, undefined]
  const answer: SearchAnswer = { results, products: products ?? null }
  return Response.json(answer, { headers: { 'cache-control': 'no-store' } })
}
