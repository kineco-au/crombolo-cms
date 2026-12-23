import { defineForm } from '@crombolo/crombolo'
import { writeToTheDesk } from '../content-types/writeToTheDesk.type.ts'

// The page's own form, until the island is there and where scripts do not run. The island,
// `components/shared/contact-form.tsx`, draws the same type's fields in the browser.
export const WriteToTheDesk = defineForm(
  { name: 'Write to the desk', key: '3e9a5b71-2c4d-4f8e-9a16-5b0c7d2e4f58', type: writeToTheDesk },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. A sub-editor reads every message, and we reply within three working days.</p>
    ) : (
      <>
        {fields.readerName}
        {fields.readerEmail}
        {fields.reason}
        {fields.storyLink}
        {fields.message}
        {fields.consent}
        {submit('Send to the desk')}
      </>
    ),
)
