import type { PageProps } from '@crombolo/crombolo'
import { ContactEnquiry } from '../forms/contactEnquiry.tsx'
import { Layout } from '../shared/layout.tsx'
import { Eyebrow, PageHeader, Prose } from '../shared/section-intro.tsx'
import type { contactPage } from './contactPage.type.ts'

export default async function ContactPage({ model, nav }: PageProps<typeof contactPage>) {
  const image = (await model.media('asideImage'))[0]
  return (
    <Layout model={model} nav={nav}>
      <PageHeader model={model} />
      <section class="page-column grid gap-12 pt-12 pb-16 md:grid-cols-[3fr_2fr]">
        <div class="form-site">{model.hasValue('enquiryForm') ? <ContactEnquiry /> : null}</div>
        <aside>
          <Eyebrow>{model.text('asideEyebrow')}</Eyebrow>
          <h2 class="heading-display mt-3 text-3xl leading-tight">{model.text('asideHeading')}</h2>
          <Prose>{model.html('asideBody')}</Prose>
          {image ? (
            <img
              class="mt-8 h-56 w-full object-cover"
              src={image.cropUrl({ width: 1200, height: 800 })}
              alt={image.name}
            />
          ) : null}
        </aside>
      </section>
    </Layout>
  )
}
