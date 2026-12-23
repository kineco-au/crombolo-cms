import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/enquiries.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

// The Contact page picks this form in its `enquiryForm` property. The Next.js app draws it from
// the Delivery API, in `web/components/enquiry-form.tsx`; this markup is the CMS's own page's.
export const ContactEnquiry = defineForm(
  {
    name: 'Write to the cove',
    key: '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04',
    type: enquiry,
    action: send,
  },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Received. We answer from the stillhouse office within two working days.</p>
    ) : (
      <>
        <div class="grid gap-5">{Object.values(fields)}</div>
        {submit('Send message')}
      </>
    ),
)
