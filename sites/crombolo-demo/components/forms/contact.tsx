import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/messages.ts'
import { contactMessage } from '../content-types/contactMessage.type.ts'

/** Its words are the editor's, from the page, and the dictionary's where they leave one empty. */
export const Contact = defineForm(
  {
    name: 'Contact',
    key: '5e2c7a10-3f4b-4c6d-9a18-6b7d0e1f2a31',
    type: contactMessage,
    action: send,
    values: ['button', 'thanks', 'recipients'],
  },
  ({ fields, submit, sent, values, dictionary }) =>
    sent ? (
      <p>{values.thanks || dictionary('contact.thanks')}</p>
    ) : (
      <div class="space-y-6">
        <div class="grid gap-5 sm:grid-cols-2">
          {fields.visitorName}
          {fields.visitorEmail}
        </div>
        {fields.message}
        {submit(values.button || dictionary('contact.send'))}
      </div>
    ),
)
