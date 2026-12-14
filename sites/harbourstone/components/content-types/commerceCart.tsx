/**
 * The Cart page an editor places (the built-in Cart type): its name, then the
 * cart. Always private. Written by `crombolo commerce add`, then put in the site's
 * layout (story 576).
 */
import type { PageProps } from '@crombolo/crombolo'
import Cart from '../shared/Cart.tsx'
import { Layout } from '../shared/layout.tsx'

export default function CommerceCart({ model, nav }: PageProps) {
  return (
    <Layout model={model} nav={nav}>
      <main class="page-column cart-page pt-16 pb-16 md:pt-24">
        <h1 class="heading-display text-5xl leading-none">{model.name}</h1>
        <Cart />
      </main>
    </Layout>
  )
}
