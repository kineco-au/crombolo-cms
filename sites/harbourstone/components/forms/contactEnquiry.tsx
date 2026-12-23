import { defineForm } from '@crombolo/crombolo'
import { contactEnquiry } from '../content-types/contactEnquiry.type.ts'
import { asked, Field } from '../shared/form-field.tsx'

export const ContactEnquiry = defineForm(
  { key: '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04', name: 'Write to the cove', type: contactEnquiry },
  ({ fields, submit, sent }) => {
    if (sent) return 'Received. We answer from the stillhouse office within two working days.'
    return (
      <>
        <fieldset class="crombolo-form__page">
          <div class="crombolo-form__group">
            {fields.visitorName}
            {fields.visitorEmail}
            <Field part={fields.topic}>
              <select {...asked(fields.topic)}>
                <option value="" />
                {fields.topic.choices.map(({ value, label }) => (
                  <option
                    value={value}
                    selected={value === (fields.topic.values[0] ?? 'Book a distillery visit')}
                  >
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {fields.company}
            {fields.phone}
            <Field part={fields.message}>
              <textarea
                rows={5}
                placeholder="Preferred dates, party size, or the bottling you are after."
                {...asked(fields.message)}
              >
                {fields.message.answer}
              </textarea>
            </Field>
            {fields.consent}
          </div>
        </fieldset>
        <div class="crombolo-form__actions">{submit('Send message')}</div>
      </>
    )
  },
)
