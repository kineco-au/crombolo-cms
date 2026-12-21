import { Suspense } from 'react'
import { hrefOf, type Page } from '@/lib/content'
import { crombolo } from '@/lib/crombolo'
import { Eyebrow } from './section-intro'
import { ShopListings } from './shop-listings'

/** The bottling pages by the product each sells, so a whisky links to its page. */
export async function bottlingHrefs(): Promise<Map<string, string>> {
  const found = await crombolo.content({ filter: 'contentType:expression', take: 100 })
  const hrefs = new Map<string, string>()
  for (const page of found.items) {
    const [ref] = ((page.properties as Record<string, unknown>).product ?? []) as Array<{
      handle?: string
    }>
    if (ref?.handle) hrefs.set(ref.handle, hrefOf(page))
  }
  return hrefs
}

async function Listings({ page }: { page: Page }) {
  return <ShopListings path={hrefOf(page)} hrefs={Object.fromEntries(await bottlingHrefs())} />
}

/** The Shop (story 576): the single malts, filtered as the visitor asks, then the gifts. */
export function ShopPage({ page }: { page: Page }) {
  return (
    <>
      <header className="page-column pt-16 pb-6 md:pt-24">
        <Eyebrow>The shop</Eyebrow>
        <h1 className="heading-display mt-3 text-5xl leading-none md:text-7xl">{page.name}</h1>
      </header>
      <Suspense>
        <Listings page={page} />
      </Suspense>
    </>
  )
}
