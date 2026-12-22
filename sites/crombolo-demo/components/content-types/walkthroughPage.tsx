import type { PageProps, PublishedContent } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import WalkthroughView, { type Walkthrough } from '../shared/walkthrough.tsx'
import type { walkthroughPage } from './walkthroughPage.type.ts'

export default async function WalkthroughPage(props: PageProps<typeof walkthroughPage>) {
  const { model, nav, dictionary } = props
  const start = (await model.value('start')) as PublishedContent | undefined
  const pair = (await model.value('pair')) as PublishedContent | undefined
  const features = ((await model.value('features')) ?? []) as PublishedContent[]
  const list = nav.parent(model)
  const steps = model.text('walkthrough')
  const body = <div class="prose-site">{model.html('body')}</div>
  return (
    <Layout {...props}>
      <PageHeader model={model} narrow />
      <div class="text-column">
        {start ? (
          <p class="mb-8 rounded border border-line bg-cream px-5 py-4">
            {dictionary('walkthrough.start')}{' '}
            <a class="font-semibold text-green hover:text-terracotta" href={start.url}>
              {start.text('title') || start.name}
            </a>
          </p>
        ) : null}
        {pair ? (
          <p class="mb-8">
            {dictionary(
              String(model.value('way')) === 'back-office'
                ? 'walkthrough.toCommandLine'
                : 'walkthrough.toBackOffice',
            )}{' '}
            <a class="font-semibold text-green hover:text-terracotta" href={pair.url}>
              {pair.text('title') || pair.name}
            </a>
          </p>
        ) : null}
        {/* The steps show one at a time once the view mounts, and the whole page until then. */}
        {steps ? (
          <WalkthroughView
            walk={JSON.parse(steps) as Walkthrough}
            words={{
              terminal: dictionary('walkthrough.terminal'),
              copy: dictionary('walkthrough.copy'),
              copied: dictionary('walkthrough.copied'),
              step: dictionary('walkthrough.step'),
              steps: dictionary('steps.label'),
              back: dictionary('feature.back'),
              next: dictionary('feature.next'),
              continue: dictionary('walkthrough.continue'),
            }}
            load="load"
          >
            {body}
          </WalkthroughView>
        ) : (
          body
        )}
        {features.length > 0 ? (
          <p class="mt-12">
            {dictionary('walkthrough.feature')}{' '}
            {features.map((feature, at) => (
              <>
                {at > 0 ? ', ' : ''}
                <a class="font-semibold text-green hover:text-terracotta" href={feature.url}>
                  {feature.text('title') || feature.name}
                </a>
              </>
            ))}
          </p>
        ) : null}
        <p class="mt-12 flex flex-wrap justify-between gap-4 border-t border-line pt-4 text-sm">
          {list ? <a href={list.url}>{dictionary('walkthrough.all')}</a> : null}
          {model.hasValue('editUrl') ? (
            <a href={model.text('editUrl')}>{dictionary('docs.suggest')}</a>
          ) : null}
        </p>
      </div>
    </Layout>
  )
}
