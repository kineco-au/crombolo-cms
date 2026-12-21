import { RichText } from '@crombolo/next-integration/components'
import { hrefOf, image, type Page, richText, text } from '@/lib/content'
import { PlacedEnquiryForm } from './enquiry-form'
import { Picture } from './picture'
import { Eyebrow, PageHeader } from './section-intro'

export function ContactPage({ page }: { page: Page }) {
  const picked = (page.properties as Record<string, unknown>).enquiryForm as { id?: string } | null
  return (
    <>
      <PageHeader page={page} />
      <section className="page-column grid gap-12 pt-12 pb-16 md:grid-cols-[3fr_2fr] md:gap-16">
        <div>{picked?.id ? <PlacedEnquiryForm path={hrefOf(page)} /> : null}</div>
        <aside>
          <Eyebrow>{text(page, 'asideEyebrow')}</Eyebrow>
          <h2 className="heading-display mt-3 text-3xl">{text(page, 'asideHeading')}</h2>
          <RichText value={richText(page, 'asideBody')} className="prose-site mt-5" />
          <Picture media={image(page, 'asideImage')} className="mt-8 h-56 w-full object-cover" />
        </aside>
      </section>
    </>
  )
}
