import { Blocks, type PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import type { contactPage } from './contactPage.type.ts'

export default function ContactPage(props: PageProps<typeof contactPage>) {
  const { model } = props
  return (
    <Layout {...props}>
      <PageHeader model={model} />
      <section class="page-column grid grid-cols-1 gap-12 md:grid-cols-5">
        <div class="md:col-span-3">
          <Blocks items={model.value('form')} />
        </div>
        <aside class="prose-site md:col-span-2">{model.html('aside')}</aside>
      </section>
    </Layout>
  )
}
