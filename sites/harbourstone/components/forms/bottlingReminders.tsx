import { defineForm } from '@crombolo/crombolo'
import { remindMe } from '../actions/bottlings.ts'
import { bottlingReminder } from '../content-types/bottlingReminder.type.ts'

/** Drawn on each bottling's page, which hands it the bottling's name. */
export const BottlingReminders = defineForm(
  {
    name: 'Bottling reminders',
    type: bottlingReminder,
    action: remindMe,
    values: ['bottling'],
  },
  ({ fields: { email }, submit, sent, values }) =>
    sent ? (
      <p>{sent.message ?? `We will tell you when ${values.bottling} is back.`}</p>
    ) : (
      <div class="flex flex-wrap items-end gap-3">
        <div class="min-w-56 flex-1">
          <label for={email.id}>Tell me when the next batch of {values.bottling} is out</label>
          {email.input}
        </div>
        {submit('Remind me')}
        {email.error}
      </div>
    ),
)
