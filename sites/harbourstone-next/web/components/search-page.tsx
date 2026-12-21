import { Suspense } from 'react'
import { hrefOf, type Page, text } from '@/lib/content'
import { SearchResults } from './search-results'
import { Eyebrow, PageTitle } from './section-intro'
import { bottlingHrefs } from './shop-page'

async function Results({ page }: { page: Page }) {
  return (
    <SearchResults
      path={hrefOf(page)}
      standfirst={text(page, 'standfirst')}
      hrefs={Object.fromEntries(await bottlingHrefs())}
    />
  )
}

export function SearchPage({ page }: { page: Page }) {
  return (
    <header className="page-column pt-16 pb-6 md:pt-24">
      <Eyebrow>{text(page, 'eyebrow')}</Eyebrow>
      <PageTitle>{text(page, 'title')}</PageTitle>
      <Suspense fallback={null}>
        <Results page={page} />
      </Suspense>
    </header>
  )
}
