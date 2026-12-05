import type { PageProps } from '@crombolo/crombolo'
import { BottlingCard } from '../shared/bottling.tsx'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/section-intro.tsx'
import type { whiskyList } from './whiskyList.type.ts'

export default function WhiskyList({ model, nav }: PageProps<typeof whiskyList>) {
  return (
    <Layout model={model} nav={nav}>
      <PageHeader model={model} />
      <section class="page-column">
        <ul class="mt-10 grid gap-6 md:grid-cols-2 md:gap-8">
          {nav.children(model).map((bottling) => (
            <BottlingCard bottling={bottling} detailed />
          ))}
        </ul>
      </section>
    </Layout>
  )
}
