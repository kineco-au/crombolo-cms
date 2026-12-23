import { Form, type PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { Eyebrow, PageHeader } from '../shared/section-intro.tsx'
import type { contactPage } from './contactPage.type.ts'

export default async function ContactPage({ model, nav }: PageProps<typeof contactPage>) {
  // A `formPicker` property arrives as the form it names, `components/forms/contactEnquiry.tsx`,
  // which `<Form>` draws: with what was wrong after a refused post, and its thanks after one sent.
  const form = model.value('enquiryForm')
  const image = (await model.media('asideImage'))[0]
  return (
    <Layout model={model} nav={nav}>
      <PageHeader model={model} />
      <section class="page-column grid gap-12 pt-12 pb-16 md:grid-cols-[3fr_2fr]">
        <div class="form-site">{form ? <Form form={form} /> : null}</div>
        <aside>
          <Eyebrow>{model.text('asideEyebrow')}</Eyebrow>
          <h2 class="heading-display mt-3 text-3xl leading-tight">{model.text('asideHeading')}</h2>
          <div class="prose-site mt-5">{model.html('asideBody')}</div>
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
