import type { PageProps, PublishedElement } from '@crombolo/crombolo'
import { BottlingReminders } from '../forms/bottlingReminders.tsx'
import AddToCart from '../shared/AddToCart.tsx'
import { specOf, TastingNotes } from '../shared/bottling.tsx'
import { Layout } from '../shared/layout.tsx'
import Price from '../shared/Price.tsx'
import ProductJsonLd from '../shared/ProductJsonLd.tsx'
import { Eyebrow, Standfirst } from '../shared/section-intro.tsx'
import type { expression } from './expression.type.ts'

export default async function Expression({ model, nav }: PageProps<typeof expression>) {
  const bottle = (await model.media('bottleImage'))[0]
  const notes = (model.value('tastingNotes') ?? []) as PublishedElement[]
  const range = nav.parent(model)
  // Story 576: the bottling in the shop, when it is sold there.
  const product = (await model.value('product'))?.[0]
  return (
    <Layout model={model} nav={nav}>
      {product ? <ProductJsonLd product={product} url={model.url} /> : null}
      <article class="page-column grid items-start gap-10 pt-12 pb-16 md:grid-cols-[minmax(0,2fr)_3fr] md:gap-12">
        <div class="border border-line bg-foam">
          {bottle ? (
            <img
              class="w-full"
              src={bottle.cropUrl({ width: 760, height: 1140 })}
              alt={bottle.name}
            />
          ) : null}
        </div>
        <div>
          <Eyebrow>{specOf(model)}</Eyebrow>
          <h1 class="heading-display mt-3 text-5xl leading-none md:text-6xl">
            {model.text('title')}
          </h1>
          {model.hasValue('summary') ? <Standfirst>{model.text('summary')}</Standfirst> : null}
          <div class="prose-site mt-5">{model.html('bodyText')}</div>
          {product ? (
            <div class="buy mt-8 border-t border-line pt-6">
              <p class="text-2xl">
                <Price product={product} />
              </p>
              <AddToCart product={product} />
            </div>
          ) : null}
          <TastingNotes notes={notes} />
          <div class="form-reminder mt-10 border-t border-line pt-8">
            <BottlingReminders values={{ bottling: model.text('title') }} />
          </div>
          {range ? (
            <p class="mt-10 text-xs font-medium tracking-caps text-brass-deep uppercase">
              <a class="hover:text-ink motion-safe:transition-colors" href={range.url}>
                Back to {range.text('title')}
              </a>
            </p>
          ) : null}
        </div>
      </article>
    </Layout>
  )
}
