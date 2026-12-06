import { Form, type PageProps, type SchemaForm } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import type { contactPage } from './contactPage.type.ts'

/**
 * The form's own markup is its component, `components/forms/contact.tsx`; what is left
 * here is what `<Form>` draws around it: a refused post's summary, and the thanks.
 */
const FORM = [
  '[&_form>div:has(>ul)]:rounded [&_form>div:has(>ul)]:border [&_form>div:has(>ul)]:border-danger/30 [&_form>div:has(>ul)]:bg-danger/5 [&_form>div:has(>ul)]:px-4 [&_form>div:has(>ul)]:py-3 [&_form>div:has(>ul)]:text-danger',
  '[&_form>div>ul]:list-disc [&_form>div>ul]:ps-5',
  '[&>div]:rounded [&>div]:border [&>div]:border-green/30 [&>div]:bg-green/5 [&>div]:p-5 [&>div]:text-green-deep',
].join(' ')

/** Passing `submission` on keeps a refused post's errors inside this layout. */
export default function ContactPage(props: PageProps<typeof contactPage>) {
  const { model, submission } = props
  const form = model.value('enquiryForm') as SchemaForm | null
  return (
    <Layout {...props}>
      <PageHeader model={model} />
      <section class={`page-column grid grid-cols-1 gap-12 md:grid-cols-5`}>
        <div class={`md:col-span-3 ${FORM}`}>
          {form ? <Form form={form} submission={submission} /> : null}
        </div>
        <aside class={`prose-site md:col-span-2`}>{model.html('aside')}</aside>
      </section>
    </Layout>
  )
}
