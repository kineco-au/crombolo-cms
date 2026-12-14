import type { Navigation, Product, PublishedContent } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import Price from './Price.tsx'

/**
 * The bottling pages by the product each sells: the Shop links a bottling's product to
 * its page, which says more than the shop does.
 */
export function bottlingPages(nav: Navigation): Map<string, PublishedContent> {
  const pages = new Map<string, PublishedContent>()
  const home = nav.root()[0]
  if (!home) return pages
  for (const range of nav.children(home))
    for (const page of nav.children(range)) {
      if (page.contentType.alias !== 'expression') continue
      const [ref] = page.references('product') as Array<{ handle?: string }>
      if (ref?.handle) pages.set(ref.handle, page)
    }
  return pages
}

/** Where a product is shown: its bottling's page, or its page in the Shop. */
export async function productHref(
  product: Product,
  pages: Map<string, PublishedContent>,
): Promise<string> {
  return pages.get(product.handle)?.url ?? (await site().commerce.productUrl(product)) ?? '#'
}

/** One product in a list: its picture, name and price. */
export async function ProductCard({
  product,
  pages,
}: {
  product: Product
  pages: Map<string, PublishedContent>
}) {
  const image = product.images[0]
  const href = await productHref(product, pages)
  return (
    <li class="flex flex-col border border-line bg-card">
      {image ? (
        <a class="block bg-foam" href={href}>
          <img class="aspect-square w-full object-cover" src={image.url} alt={image.alt ?? ''} />
        </a>
      ) : null}
      <div class="p-5">
        <h3 class="heading-display text-2xl leading-tight">
          <a class="no-underline hover:text-brass-deep motion-safe:transition-colors" href={href}>
            {product.title}
          </a>
        </h3>
        <p class="mt-2 text-sm text-muted">{product.description}</p>
        <p class="mt-3 font-medium">
          <Price product={product} />
        </p>
      </div>
    </li>
  )
}
