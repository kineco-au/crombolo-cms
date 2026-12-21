import type { ShopAnswer } from '@/lib/answers'
import { crombolo } from '@/lib/crombolo'

/** The address's choices: each filter's values, the sort and the page. */
function choiceOf(query: URLSearchParams) {
  const choice: Record<string, string[]> = {}
  for (const name of new Set(query.keys()))
    if (name !== 'sort' && name !== 'after') choice[name] = query.getAll(name)
  return { choice, sort: query.get('sort') ?? undefined, after: query.get('after') ?? undefined }
}

/** The Shop's listings for the address's query (story 576), for `<ShopListings>`; never kept. */
export async function GET(request: Request) {
  const { choice, sort, after } = choiceOf(new URL(request.url).searchParams)
  const [malts, gifts] = await Promise.all([
    crombolo.fresh.client.listing('single-malts', { choice, sort, after, first: 12 }),
    crombolo.fresh.client.listing('gifts', { first: 6 }),
  ])
  const answer: ShopAnswer = { malts: malts ?? null, gifts: gifts ?? null }
  return Response.json(answer, { headers: { 'cache-control': 'no-store' } })
}
