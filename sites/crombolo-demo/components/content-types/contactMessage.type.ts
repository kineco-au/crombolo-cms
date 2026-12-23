import { email, formType, textarea, textstring } from '@crombolo/crombolo/schema'

// One form in every language: {#key} names a dictionary item, and shows in the
// page's language. See content/dictionary.ts and docs/forms.md.
export const contactMessage = formType({
  name: 'Contact message',
  minimumSubmitSeconds: 3,
  properties: {
    visitorName: {
      type: textstring,
      name: '{#contact.name}',
      mandatory: true,
      mandatoryMessage: '{#contact.nameNeeded}',
      autocomplete: 'name',
    },
    visitorEmail: {
      type: email,
      name: '{#contact.email}',
      mandatory: true,
      mandatoryMessage: '{#contact.emailNeeded}',
      autocomplete: 'email',
    },
    message: {
      type: textarea,
      name: '{#contact.message}',
      mandatory: true,
      mandatoryMessage: '{#contact.messageNeeded}',
    },
  },
})
