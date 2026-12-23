import {
  dropdown,
  email,
  formType,
  textarea,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'

// What the Contact page asks: each property is a field of its form, `components/forms/contactEnquiry.tsx`.
//
// Entries land in the Inbox. `phone` is marked sensitive, so it is withheld from anyone without
// the sensitive-data permission, in the CSV export as on the screen.
export const enquiry = formType({
  name: 'Enquiry',
  minimumSubmitSeconds: 3,
  properties: {
    visitorName: {
      type: textstring,
      name: 'Name',
      mandatory: true,
      mandatoryMessage: 'We need a name to reply to',
      autocomplete: 'name',
    },
    visitorEmail: {
      type: email,
      name: 'Email',
      mandatory: true,
      mandatoryMessage: 'We need an email address to reply to',
      autocomplete: 'email',
    },
    topic: {
      type: dropdown,
      name: 'Subject',
      mandatory: true,
      mandatoryMessage: 'Choose a subject',
      choices: ['Book a distillery visit', 'Trade and allocation', 'Press', 'Something else'],
    },
    company: {
      type: textstring,
      name: 'Company',
      description: 'Who you buy for, and where',
      mandatory: true,
      mandatoryMessage: 'We need the company name for a trade enquiry',
      showWhen: { field: 'topic', equals: 'Trade and allocation' },
    },
    phone: {
      type: textstring,
      name: 'Phone',
      description: 'Only if you would rather we rang',
      sensitive: true,
      autocomplete: 'tel',
    },
    message: {
      type: textarea,
      name: 'Message',
      description: 'Preferred dates, party size, or the bottling you are after.',
      mandatory: true,
      mandatoryMessage: 'Tell us what you are after',
    },
    consent: {
      type: trueFalse,
      name: 'I am happy for Harbourstone to hold these details in order to answer my message.',
      mandatory: true,
      mandatoryMessage: 'We cannot store your message without this',
    },
  },
})
