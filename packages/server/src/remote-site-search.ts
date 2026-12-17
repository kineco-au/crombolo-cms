/**
 * A visitor's search over the remote protocol (story 588): what `crombolo search`
 * asks, here and of a hosted site. docs/remote-protocol.md, "Site search".
 */
import { publishedRange, SiteSearchRefused, tagPairs } from '@crombolo/core'
import { type Db, siteSearchTagProperties } from '@crombolo/data'
import type { SiteSearchPort } from '@crombolo/render'

export const SITE_SEARCH = 'site-search'

const MAX_TAKE = 100

export async function answerSiteSearch(
  db: Db,
  search: SiteSearchPort,
  params: URLSearchParams,
  refuse: (title: string) => Response,
  unavailable: () => Response,
): Promise<Response> {
  const term = params.get('term')?.trim() ?? ''
  if (!term) return refuse('Say what to search for')
  const whole = (name: string, fallback: number) => {
    const given = params.get(name)
    return given === null ? fallback : /^\d+$/.test(given) ? Number(given) : undefined
  }
  const skip = whole('skip', 0)
  const take = whole('take', 10)
  if (skip === undefined || take === undefined || take < 1 || take > MAX_TAKE)
    return refuse(`skip and take are whole numbers, take 1–${MAX_TAKE}`)
  const tags = tagPairs(params.getAll('tag'))
  if (!tags) return refuse('Each tag must be <property>=<value>')
  const wanted = Object.keys(tags)
  if (wanted.length > 0) {
    const known = await siteSearchTagProperties(db)
    const unknown = wanted.find((property) => !known.includes(property))
    if (unknown)
      return refuse(
        `No Tags property "${unknown}" is in site search: ${known.length > 0 ? `there is ${known.join(', ')}` : 'there are none'}`,
      )
  }
  const { range, problem } = publishedRange(params.get('from'), params.get('to'))
  if (problem) return refuse(`"${problem}" must be a date, such as 2026-10-01`)
  const counts = params.getAll('count')
  try {
    const found = await search(term, {
      culture: params.get('culture'),
      types: params.getAll('type'),
      ...(wanted.length > 0 ? { tags } : {}),
      ...(range ? { published: range } : {}),
      ...(counts.length > 0 ? { counts } : {}),
      skip,
      take,
    })
    if (found.unavailable) return unavailable()
    return Response.json({
      total: found.total,
      items: found.items.map(({ content, name, url, excerpt }) => ({
        id: content.key,
        name,
        url,
        contentType: content.contentType.alias,
        excerpt: excerpt.map((segment) => segment.text).join(''),
      })),
      ...(found.counts ? { counts: found.counts } : {}),
    })
  } catch (error) {
    if (error instanceof SiteSearchRefused) return refuse(error.message)
    throw error
  }
}
