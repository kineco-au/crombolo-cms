import { form } from '@crombolo/crombolo/schema'

// One form in every language: {#key} names a dictionary item, and shows in the
// page's language. See content/dictionary.toml and docs/forms.md.
export const contact = form({
  key: '5e2c7a10-3f4b-4c6d-9a18-6b7d0e1f2a31',
  name: 'Contact',
  submitLabel: '{#contact.send}',
  messageOnSubmit: '{#contact.thanks}',
  minimumSubmitSeconds: 3,
  pages: [
    {
      groups: [
        {
          fields: [
            {
              alias: 'visitorName',
              type: 'shortAnswer',
              caption: '{#contact.name}',
              mandatory: true,
              mandatoryMessage: '{#contact.nameNeeded}',
              autocomplete: 'name',
            },
            {
              alias: 'visitorEmail',
              type: 'email',
              caption: '{#contact.email}',
              mandatory: true,
              mandatoryMessage: '{#contact.emailNeeded}',
              autocomplete: 'email',
            },
            {
              alias: 'message',
              type: 'longAnswer',
              caption: '{#contact.message}',
              mandatory: true,
              mandatoryMessage: '{#contact.messageNeeded}',
              rows: 5,
            },
          ],
        },
      ],
    },
  ],
})
