import { email, formType } from '@crombolo/crombolo/schema'

// Who to tell when a bottling is back, asked on its page by `components/forms/bottlingReminders.tsx`.
export const bottlingReminder = formType({
  name: 'Bottling reminder',
  properties: {
    email: {
      type: email,
      name: 'Email',
      mandatory: true,
      mandatoryMessage: 'Enter an e-mail address, such as you@example.com.',
      autocomplete: 'email',
    },
  },
})
