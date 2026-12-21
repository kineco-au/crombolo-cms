'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { PER_PAGE, type SearchAnswer } from '@/lib/answers'
import { hrefOf, text } from '@/lib/fields'
import { useAnswer } from '@/lib/use-answer'
import { Eyebrow, Standfirst } from './section-intro'
import { ProductCard } from './shop'

const NONE: SearchAnswer = { results: { total: 0, items: [] }, products: null }

/**
 * The search box, and the pages matching `?q=`, best first, ten at a time: asked for in the
 * browser, never kept, so the page around them is built ahead.
 */
export function SearchResults({
  path,
  standfirst,
  hrefs,
}: {
  path: string
  standfirst: string
  hrefs: Record<string, string>
}) {
  const params = useSearchParams()
  const query = (params.get('q') ?? '').trim()
  const at = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const answer = useAnswer<SearchAnswer>(
    query ? `/api/search?${new URLSearchParams({ q: query, page: String(at) })}` : undefined,
  )
  if (query && answer === undefined) return null
  const { results, products } = (query && answer) || NONE
  const pages = Math.ceil(results.total / PER_PAGE)
  const link = (n: number) => `${path}?q=${encodeURIComponent(query)}&page=${n}`
  return (
    <>
      <search>
        <form key={query} className="mt-8 flex max-w-xl flex-wrap gap-3" action={path} method="get">
          <input
            type="search"
            name="q"
            defaultValue={query}
            aria-label="Search the site"
            className="form-field min-w-48 flex-1"
          />
          <button className="btn-ink" type="submit">
            Search
          </button>
        </form>
      </search>
      {query ? (
        <Standfirst>
          {results.unavailable
            ? 'Search is unavailable right now. Please try again in a few minutes.'
            : results.total === 0
              ? `Nothing matches “${query}”.`
              : `${results.total} ${results.total === 1 ? 'page matches' : 'pages match'} “${query}”.`}
        </Standfirst>
      ) : standfirst ? (
        <Standfirst>{standfirst}</Standfirst>
      ) : null}
      {products && products.products.length > 0 ? (
        <section className="mt-12">
          <h2 className="heading-display text-3xl">In the shop</h2>
          <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.products.map((product) => (
              <ProductCard key={product.id} product={product} href={hrefs[product.handle]} />
            ))}
          </ul>
        </section>
      ) : null}
      {results.items.length > 0 ? (
        <section className="mt-12">
          {products && products.products.length > 0 ? (
            <h2 className="heading-display mb-4 text-3xl">On the site</h2>
          ) : null}
          <ol className="max-w-2xl">
            {results.items.map((item) => (
              <li key={item.id} className="border-t border-line py-7">
                <Eyebrow>{text(item, 'eyebrow')}</Eyebrow>
                <h2 className="heading-display mt-2 text-2xl">
                  <Link
                    className="hover:text-brass-deep motion-safe:transition-colors"
                    href={hrefOf(item)}
                  >
                    {text(item, 'title') || item.name}
                  </Link>
                </h2>
                <p
                  className="mt-3 text-muted [&_mark]:bg-transparent [&_mark]:font-medium [&_mark]:text-ink"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by the CMS but for the <mark>s.
                  dangerouslySetInnerHTML={{ __html: item.excerpt }}
                />
              </li>
            ))}
          </ol>
          {pages > 1 ? (
            <nav
              className="caps flex max-w-2xl items-baseline justify-between border-t border-line pt-7 text-muted [&_a]:text-brass-deep"
              aria-label="Search results pages"
            >
              {at > 1 ? <Link href={link(at - 1)}>Previous</Link> : <span />}
              <span>
                Page {at} of {pages}
              </span>
              {at < pages ? <Link href={link(at + 1)}>Next</Link> : <span />}
            </nav>
          ) : null}
        </section>
      ) : null}
    </>
  )
}
