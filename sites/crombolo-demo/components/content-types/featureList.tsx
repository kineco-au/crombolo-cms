import type { PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import { pathOf, ROLES } from '../shared/paths.ts'
import type { featureList } from './featureList.type.ts'

/** The features below this page by role and stage, narrowed by `?role=` to one of `ROLES`. */
export default async function FeatureList(props: PageProps<typeof featureList>) {
  const { model, nav, searchParams, dictionary } = props
  const { role } = await searchParams
  const chosen = ROLES.find((known) => known === role)
  const features = nav.children(model)
  return (
    <Layout {...props}>
      <PageHeader model={model} />
      <div class="page-column">
        <nav class="filter-bar" aria-label={dictionary('features.filter')}>
          <a class="chip" href={model.url} aria-current={chosen ? undefined : 'true'}>
            {dictionary('features.all')}
          </a>
          {ROLES.map((name) => (
            <a
              class="chip"
              href={`${model.url}?role=${name}`}
              aria-current={name === chosen ? 'true' : undefined}
            >
              {dictionary(`role.${name}`)}
            </a>
          ))}
        </nav>
        {ROLES.filter((name) => !chosen || name === chosen).map((name) => (
          <section class="mb-14">
            <h2 class="font-serif text-3xl/tight font-bold">{dictionary(`role.${name}`)}</h2>
            {pathOf(name, features).map((stage) => (
              <section class="mt-6 border-t border-line pt-5">
                <h3 class="eyebrow mb-4">{dictionary(`stage.${stage.name}`)}</h3>
                <ul class="grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
                  {stage.features.map(async (feature) => {
                    const image = (await feature.media('image'))[0]
                    return (
                      <li>
                        {image ? (
                          <img
                            class="mb-3 rounded"
                            src={image.cropUrl({ width: 640, height: 400 })}
                            alt=""
                          />
                        ) : null}
                        <h4 class="font-serif text-xl/snug font-bold">
                          <a class="text-ink no-underline hover:text-green" href={feature.url}>
                            {feature.text('title')}
                          </a>
                        </h4>
                        <p class="mt-1">{feature.text('summary')}</p>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </section>
        ))}
      </div>
    </Layout>
  )
}
