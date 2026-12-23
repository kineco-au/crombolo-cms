import { cms } from '@/lib/cms'
import { image, type PageOf, richText } from '@/lib/content'
import { useLoad } from '@/lib/use-load'
import { EnquiryForm } from './enquiry-form'
import { Picture } from './picture'
import { RichText } from './rich-text'
import { Eyebrow, PageHeader } from './section-intro'

/** The form, drawn by the app from the site's own definition (story 748). */
function FreshForm({ id }: { id: string }) {
  const form = useLoad(id, () => cms.form(id))
  if (!form) return <p className="text-muted">Loading the form…</p>
  return <EnquiryForm form={form} />
}

export function ContactPage({ page }: { page: PageOf<'contactPage'> }) {
  const id = page.properties.enquiryForm?.id
  return (
    <>
      <PageHeader page={page} />
      <section className="page-column grid gap-12 pt-12 pb-16 md:grid-cols-[3fr_2fr] md:gap-16">
        <div>{id ? <FreshForm id={id} /> : null}</div>
        <aside>
          <Eyebrow>{page.properties.asideEyebrow}</Eyebrow>
          <h2 className="heading-display mt-3 text-3xl">{page.properties.asideHeading}</h2>
          <RichText value={richText(page, 'asideBody')} className="prose-site mt-5" />
          <Picture media={image(page, 'asideImage')} className="mt-8 h-56 w-full object-cover" />
        </aside>
      </section>
    </>
  )
}
