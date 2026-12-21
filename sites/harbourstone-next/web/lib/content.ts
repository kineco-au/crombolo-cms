/** The site's tree, read from the CMS; and the page values `fields.ts` reads. */
import { crombolo } from './crombolo'
import type { Page } from './fields'

export * from './fields'

/** The home page and the pages below it, in the order editors gave them. */
export async function siteTree(): Promise<{ home: Page | undefined; sections: Page[] }> {
  const home = await crombolo.page('/')
  if (!home.ok) return { home: undefined, sections: [] }
  return { home: home.value, sections: await childrenOf(home.value) }
}

export async function childrenOf(page: Page): Promise<Page[]> {
  const children = await crombolo.content({
    fetch: `children:${page.id}`,
    sort: 'sortOrder:asc',
    take: 100,
  })
  return children.items
}
