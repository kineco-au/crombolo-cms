import {
  dropdown,
  email,
  formType,
  textarea,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'

// What readers write to the desk with. The Contact page picks its form,
// `components/forms/writeToTheDesk.tsx`, and the contact form island
// (components/shared/contact-form.tsx) draws its fields from the Delivery API and posts them from the
// browser; without JavaScript the page's own <Form> takes the post instead (docs/forms.md).
export const writeToTheDesk = formType({
  name: 'Write to the desk',
  minimumSubmitSeconds: 3,
  properties: {
    readerName: {
      type: textstring,
      name: 'Your name',
      mandatory: true,
      mandatoryMessage: 'We need a name to reply to',
      autocomplete: 'name',
    },
    readerEmail: {
      type: email,
      name: 'Email',
      mandatory: true,
      mandatoryMessage: 'We need an email address to reply to',
      autocomplete: 'email',
    },
    reason: {
      type: dropdown,
      name: 'What it is about',
      mandatory: true,
      mandatoryMessage: 'Choose what it is about',
      choices: [
        'A question about a story',
        'A correction',
        'A story we should cover',
        'Something else',
      ],
    },
    storyLink: {
      type: textstring,
      name: 'Which story',
      description: 'Its headline or its address',
      mandatory: true,
      mandatoryMessage: 'Tell us which story needs correcting',
      showWhen: { field: 'reason', equals: 'A correction' },
    },
    message: {
      type: textarea,
      name: 'Message',
      mandatory: true,
      mandatoryMessage: 'Tell us what is on your mind',
    },
    consent: {
      type: trueFalse,
      name: 'I am happy for Plain Signal to keep these details to answer my message.',
      mandatory: true,
      mandatoryMessage: 'We cannot keep your message without this',
    },
  },
})
