import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/enquiries.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

// The Contact page picks this form in its `enquiryForm` property. Only the app draws it, from the
// Delivery API, in `web/components/enquiry-form.tsx`, so it has no markup here.
export const ContactEnquiry = defineForm({
  name: 'Write to the cove',
  key: '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04',
  type: enquiry,
  action: send,
})
