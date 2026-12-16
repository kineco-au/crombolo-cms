import { type BlockItem, Blocks, type PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { OnThisPage } from '../shared/on-this-page.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import { settingsPage, walkthroughList } from '../shared/role-links.ts'
import { StepLinks, StepMenu, stepsOf } from '../shared/step-links.tsx'
import type { contentPage } from './contentPage.type.ts'

export default async function ContentPage(props: PageProps<typeof contentPage>) {
  const { model, nav, dictionary } = props
  const editUrl = model.text('editUrl')
  const sections = nav.children(model).filter((child) => child.value('steps'))
  const walkthroughs = walkthroughList(nav)
  const leadsThere = ['guidePage', 'documentationPage'].some(
    (alias) => settingsPage(props, alias)?.key === model.key,
  )
  const guides = walkthroughs && leadsThere ? [walkthroughs, ...sections] : sections
  const image = (await model.media('image'))[0]
  const guide = stepsOf(props).length > 0
  return (
    <Layout {...props}>
      <PageHeader model={model} narrow={!guide} />
      <div
        class={
          guide
            ? `page-column grid grid-cols-1 gap-x-16 gap-y-10 lg:grid-cols-[14rem_minmax(0,46rem)]`
            : 'text-column'
        }
      >
        {guide ? <StepMenu {...props} /> : null}
        <div>
          {image ? (
            <img
              class="wide-image"
              src={image.cropUrl({ width: 1200, height: 640 })}
              alt={image.name}
            />
          ) : null}
          <Blocks items={model.value('sections') as BlockItem[]} />
          {editUrl ? (
            <OnThisPage markup={model.text('body')} label={dictionary('docs.onThisPage')} />
          ) : null}
          {guides.map((section) => (
            <section class="prose-site">
              <h2>
                <a href={section.url}>{section.text('title')}</a>
              </h2>
              <p>{section.text('intro')}</p>
              <ul>
                {nav.children(section).map((child) => (
                  <li>
                    <a href={child.url}>{child.text('title') || child.name}</a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div class="prose-site">{model.html('body')}</div>
          {editUrl ? (
            <p class="mt-12 border-t border-line pt-4 text-sm">
              <a href={editUrl}>{dictionary('docs.suggest')}</a>
            </p>
          ) : null}
          <StepLinks {...props} />
        </div>
      </div>
    </Layout>
  )
}
