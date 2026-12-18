import type { Link, PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { neighbours, pathOf, type Role, type Stage } from '../shared/paths.ts'
import { Related } from '../shared/related.tsx'
import { allFeatures, pathEnd, rolePage, walkthroughsFor } from '../shared/role-links.ts'
import { StepButtons } from '../shared/step-links.tsx'
import type { feature } from './feature.type.ts'

/** A feature beside the rest of its role's path, with the one before and after it below. */
export default async function Feature(props: PageProps<typeof feature>) {
  const { model, dictionary } = props
  const image = (await model.media('image'))[0]
  const role = String(model.value('role')) as Role
  const path = pathOf(role, allFeatures(props))
  const { previous, next } = neighbours(path, model)
  return (
    <Layout {...props}>
      <div
        class={`page-column grid grid-cols-1 gap-x-16 gap-y-10 pt-12 lg:grid-cols-[15rem_minmax(0,48rem)]`}
      >
        <PathMenu {...props} role={role} path={path} />
        <article class="max-lg:order-first">
          <p class="eyebrow">{dictionary(`stage.${String(model.value('stage'))}`)}</p>
          <h1 class="heading-display">{model.text('title')}</h1>
          <p class="lede">{model.text('summary')}</p>
          {image ? (
            <img
              class="wide-image"
              src={image.cropUrl({ width: 1200, height: 640 })}
              alt={image.name}
            />
          ) : null}
          <div class="prose-site mt-6">{model.html('body')}</div>
          <Related
            label={dictionary('feature.more')}
            links={[
              ...(((await model.value('related')) ?? []) as Link[]),
              ...(await walkthroughsFor(model, props.nav)),
            ]}
          />
          <StepButtons
            labels={{ previous: dictionary('feature.back'), next: dictionary('feature.next') }}
            previous={previous ?? rolePage(role, props)}
            next={next ?? pathEnd(role, props)}
          />
        </article>
      </div>
    </Layout>
  )
}

function PathMenu(props: PageProps & { role: Role; path: Stage[] }) {
  const { model, dictionary, role, path } = props
  const end = pathEnd(role, props)
  return (
    <nav aria-label={dictionary(`role.${role}`)}>
      <a
        class="block pb-3 font-serif text-xl font-bold text-green no-underline hover:text-terracotta"
        href={rolePage(role, props)?.url}
      >
        {dictionary(`role.${role}`)}
      </a>
      {path.map((stage) => (
        <details
          class="border-t border-line"
          open={stage.features.some((feature) => feature.key === model.key)}
        >
          <summary class="flex cursor-pointer list-none items-center justify-between py-2.5 font-semibold hover:text-terracotta after:translate-y-0.5 after:border-4 after:border-transparent after:border-t-current [&::-webkit-details-marker]:hidden">
            {dictionary(`stage.${stage.name}`)}
          </summary>
          <ul class="mb-3 border-l border-line">
            {stage.features.map((feature) => (
              <li>
                <a
                  class="-ml-px block border-l-3 border-transparent px-4 py-1.5 text-ink no-underline hover:text-terracotta aria-[current=page]:border-terracotta aria-[current=page]:font-semibold aria-[current=page]:text-terracotta"
                  href={feature.url}
                  aria-current={feature.key === model.key ? 'page' : undefined}
                >
                  {feature.text('title')}
                </a>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {end ? (
        <a
          class="block border-t border-line py-2.5 text-green hover:text-terracotta"
          href={end.url}
        >
          {dictionary(`nav.${role}End`)}
        </a>
      ) : null}
    </nav>
  )
}
