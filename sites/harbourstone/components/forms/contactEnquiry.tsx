import { defineForm } from '@crombolo/crombolo'
import { enquiry } from '../content-types/enquiry.type.ts'

// The Contact page picks this form in its `enquiryForm` property. It names no action, so what is
// sent is kept, and read in the Inbox.
export const ContactEnquiry = defineForm(
  { name: 'Write to the cove', key: '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04', type: enquiry },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Received. We answer from the stillhouse office within two working days.</p>
    ) : (
      <>
        <div class="grid gap-5">
          {fields.visitorName}
          {fields.visitorEmail}
          {fields.topic}
          {fields.company}
          {fields.phone}
          {fields.message}
          {fields.consent}
        </div>
        {submit('Send message')}
      </>
    ),
)
