import { defineForm } from '@crombolo/crombolo'
import { writeToTheDesk } from '../content-types/writeToTheDesk.type.ts'
import { asked, Field } from '../shared/form-field.tsx'

export const WriteToTheDesk = defineForm(
  { key: '3e9a5b71-2c4d-4f8e-9a16-5b0c7d2e4f58', name: 'Write to the desk', type: writeToTheDesk },
  ({ fields, submit, sent }) => {
    if (sent)
      return 'Thank you. A sub-editor reads every message, and we reply within three working days.'
    return (
      <>
        <fieldset class="crombolo-form__page">
          <div class="crombolo-form__group">
            {fields.readerName}
            {fields.readerEmail}
            <Field part={fields.reason}>
              <select {...asked(fields.reason)}>
                <option value="" />
                {fields.reason.choices.map(({ value, label }) => (
                  <option
                    value={value}
                    selected={value === (fields.reason.values[0] ?? 'A question about a story')}
                  >
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {fields.storyLink}
            <Field part={fields.message}>
              <textarea rows={6} {...asked(fields.message)}>
                {fields.message.answer}
              </textarea>
            </Field>
            {fields.consent}
          </div>
        </fieldset>
        <div class="crombolo-form__actions">{submit('Send to the desk')}</div>
      </>
    )
  },
)
