import { type BlockProps, Form } from '@crombolo/crombolo'
import type { formBlock } from './formBlock.type.ts'

/**
 * The form's own markup is its component, `components/forms/contact.tsx`; what is left
 * here is what is drawn around it: a refused post's summary, and the thanks.
 */
const FORM = [
  '[&_form>div:has(>ul)]:rounded [&_form>div:has(>ul)]:border [&_form>div:has(>ul)]:border-danger/30 [&_form>div:has(>ul)]:bg-danger/5 [&_form>div:has(>ul)]:px-4 [&_form>div:has(>ul)]:py-3 [&_form>div:has(>ul)]:text-danger',
  '[&_form>div>ul]:list-disc [&_form>div>ul]:ps-5',
  '[&>div]:rounded [&>div]:border [&>div]:border-green/30 [&>div]:bg-green/5 [&>div]:p-5 [&>div]:text-green-deep',
].join(' ')

/** The form an editor picked, handed the words they wrote around it. */
export default function FormBlock({ content }: BlockProps<typeof formBlock>) {
  const heading = content.text('heading')
  return (
    <>
      {heading ? <h2 class="mb-5 font-serif text-2xl/snug font-bold">{heading}</h2> : null}
      <div class={FORM}>
        <Form
          form={content.value('form')}
          values={{
            button: content.text('button'),
            thanks: content.text('thanks'),
            recipients: content.text('recipients'),
          }}
        />
      </div>
    </>
  )
}
