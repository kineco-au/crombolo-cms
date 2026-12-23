import { type BlockProps, Form } from '@crombolo/crombolo'
import type { formBlock } from './formBlock.type.ts'

/** The form an editor picked, handed the words they wrote around it. */
export default function FormBlock({ content }: BlockProps<typeof formBlock>) {
  const heading = content.text('heading')
  return (
    <>
      {heading ? <h2 class="mb-5 font-serif text-2xl/snug font-bold">{heading}</h2> : null}
      <div class="form-site">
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
