import { form } from '@crombolo/crombolo/schema'

// A form is structure, so it is a file like the content types beside it and a
// change to it shows up in a diff (`docs/forms.md`). The Contact page points
// at this one through its `enquiryForm` property, and the Next.js app draws it
// from the Delivery API in `web/components/enquiry-form.tsx`.
//
// Submissions land in the Forms section under Entries. `phone` is marked
// sensitive, so it is redacted for anyone without the sensitive-data permission
// — in the API response and in the CSV export, not merely in the screen.
export const contactEnquiry = form({
  key: '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04',
  name: 'Write to the cove',
  submitLabel: 'Send message',
  messageOnSubmit: 'Received. We answer from the stillhouse office within two working days.',
  minimumSubmitSeconds: 3,
  pages: [
    {
      groups: [
        {
          fields: [
            {
              alias: 'visitorName',
              type: 'shortAnswer',
              caption: 'Name',
              mandatory: true,
              mandatoryMessage: 'We need a name to reply to',
              autocomplete: 'name',
            },
            {
              alias: 'visitorEmail',
              type: 'email',
              caption: 'Email',
              mandatory: true,
              mandatoryMessage: 'We need an email address to reply to',
              autocomplete: 'email',
            },
            {
              alias: 'topic',
              type: 'dropdown',
              caption: 'Subject',
              mandatory: true,
              values: [
                'Book a distillery visit',
                'Trade and allocation',
                'Press',
                'Something else',
              ],
              defaultValue: 'Book a distillery visit',
            },
            {
              alias: 'company',
              type: 'shortAnswer',
              caption: 'Company',
              helpText: 'Who you buy for, and where',
              mandatory: true,
              mandatoryMessage: 'We need the company name for a trade enquiry',
              condition: {
                rules: [{ field: 'topic', operator: 'is', value: 'Trade and allocation' }],
              },
            },
            {
              alias: 'phone',
              type: 'shortAnswer',
              caption: 'Phone',
              helpText: 'Only if you would rather we rang',
              sensitive: true,
              autocomplete: 'tel',
            },
            {
              alias: 'message',
              type: 'longAnswer',
              caption: 'Message',
              mandatory: true,
              mandatoryMessage: 'Tell us what you are after',
              placeholder: 'Preferred dates, party size, or the bottling you are after.',
              rows: 5,
            },
            {
              alias: 'consent',
              type: 'dataConsent',
              caption:
                'I am happy for Harbourstone to hold these details in order to answer my message.',
              mandatoryMessage: 'We cannot store your message without this',
            },
          ],
        },
      ],
    },
  ],
})
