import { form } from '@crombolo/crombolo/schema'

// The form readers write to the desk with. The Contact page picks it, and the
// contact form island (components/shared/contact-form.tsx) draws it from the
// Delivery API and posts it from the browser; without JavaScript the page's own
// <Form> takes the post instead (docs/forms.md).
export const writeToTheDesk = form({
  key: '3e9a5b71-2c4d-4f8e-9a16-5b0c7d2e4f58',
  name: 'Write to the desk',
  submitLabel: 'Send to the desk',
  messageOnSubmit:
    'Thank you. A sub-editor reads every message, and we reply within three working days.',
  minimumSubmitSeconds: 3,
  pages: [
    {
      groups: [
        {
          fields: [
            {
              alias: 'readerName',
              type: 'shortAnswer',
              caption: 'Your name',
              mandatory: true,
              mandatoryMessage: 'We need a name to reply to',
              autocomplete: 'name',
            },
            {
              alias: 'readerEmail',
              type: 'email',
              caption: 'Email',
              mandatory: true,
              mandatoryMessage: 'We need an email address to reply to',
              autocomplete: 'email',
            },
            {
              alias: 'reason',
              type: 'dropdown',
              caption: 'What it is about',
              mandatory: true,
              values: [
                'A question about a story',
                'A correction',
                'A story we should cover',
                'Something else',
              ],
              defaultValue: 'A question about a story',
            },
            {
              alias: 'storyLink',
              type: 'shortAnswer',
              caption: 'Which story',
              helpText: 'Its headline or its address',
              mandatory: true,
              mandatoryMessage: 'Tell us which story needs correcting',
              condition: { rules: [{ field: 'reason', operator: 'is', value: 'A correction' }] },
            },
            {
              alias: 'message',
              type: 'longAnswer',
              caption: 'Message',
              mandatory: true,
              mandatoryMessage: 'Tell us what is on your mind',
              rows: 6,
            },
            {
              alias: 'consent',
              type: 'dataConsent',
              caption: 'I am happy for Plain Signal to keep these details to answer my message.',
              mandatoryMessage: 'We cannot keep your message without this',
            },
          ],
        },
      ],
    },
  ],
})
