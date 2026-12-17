import Link from 'next/link'
import { Suspense } from 'react'
import { hrefOf, type Page, text } from '@/lib/content'
import { crombolo } from '@/lib/crombolo'
import { Eyebrow, PageTitle, Standfirst } from './section-intro'
import { ProductCard } from './shop'
import { bottlingHrefs } from './shop-page'

const PER_PAGE = 10

type Results = Awaited<ReturnType<typeof crombolo.fresh.search>> & { unavailable?: true }

/** No results, marked so, while the site's search is not answering: the API's 503. */
const whileDown = (error: unknown): Results => {
  if ((error as { status?: number }).status === 503)
    return { total: 0, items: [], unavailable: true }
  throw error
}

type Query = Promise<Record<string, string | string[] | undefined>>

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** The pages matching `?q=`, best first, ten at a time: read per request, never kept. */
async function Results({ page, searchParams }: { page: Page; searchParams: Query }) {
  const query = (first((await searchParams).q) ?? '').trim()
  const at = Math.max(1, Number.parseInt(first((await searchParams).page) ?? '1', 10) || 1)
  const results: Results = query
    ? await crombolo.fresh
        .search(query, { skip: (at - 1) * PER_PAGE, take: PER_PAGE })
        .catch(whileDown)
    : { total: 0, items: [] }
  // Story 576: the shop's products for the same words, apart: site search holds pages.
  const [products, hrefs] =
    query && at === 1
      ? await Promise.all([
          crombolo.fresh.client.productSearch(query, { first: 6 }),
          bottlingHrefs(),
        ])
      : [undefined, new Map<string, string>()]
  const pages = Math.ceil(results.total / PER_PAGE)
  const link = (n: number) => `${hrefOf(page)}?q=${encodeURIComponent(query)}&page=${n}`
  return (
    <>
      <search>
        <form className="mt-8 flex max-w-xl flex-wrap gap-3" action={hrefOf(page)} method="get">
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
      ) : text(page, 'standfirst') ? (
        <Standfirst>{text(page, 'standfirst')}</Standfirst>
      ) : null}
      {products && products.products.length > 0 ? (
        <section className="mt-12">
          <h2 className="heading-display text-3xl">In the shop</h2>
          <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.products.map((product) => (
              <ProductCard key={product.id} product={product} href={hrefs.get(product.handle)} />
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

export function SearchPage({ page, searchParams }: { page: Page; searchParams: Query }) {
  return (
    <header className="page-column pt-16 pb-6 md:pt-24">
      <Eyebrow>{text(page, 'eyebrow')}</Eyebrow>
      <PageTitle>{text(page, 'title')}</PageTitle>
      <Suspense fallback={null}>
        <Results page={page} searchParams={searchParams} />
      </Suspense>
    </header>
  )
}
