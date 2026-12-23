import type { ApiForm } from '@crombolo/delivery-client'
import { type FormEvent, useState } from 'react'
import { cms } from '@/lib/cms'

type Field = ApiForm['fields'][number]

/** The words around the fields, which are this app's own. */
const TOPIC = 'Book a distillery visit'
const PLACEHOLDERS: Record<string, string> = {
  message: 'Preferred dates, party size, or the bottling you are after.',
}

/** Whether a field's condition lets it show, given the answers so far. */
function shown({ condition }: Field, answers: Record<string, string>): boolean {
  if (!condition) return true
  const results = condition.rules.map(({ field, operator, value }) => {
    const answer = answers[field] ?? ''
    return operator === 'notEquals' ? answer !== value : answer === value
  })
  const met = condition.match === 'any' ? results.some(Boolean) : results.every(Boolean)
  return condition.action === 'hide' ? !met : met
}

/**
 * The CMS's form drawn in the app and posted straight to the CMS, so its answer, or what needs
 * correcting, shows here (stories 208, 748).
 */
export function EnquiryForm({ form }: { form: ApiForm }) {
  const { fields } = form
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map(({ alias }) => [alias, alias === 'topic' ? TOPIC : ''])),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [message, setMessage] = useState('')

  const set = (alias: string, value: string) => setAnswers((old) => ({ ...old, [alias]: value }))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setState('sending')
    try {
      const answer = await cms.sendForm(form, new FormData(event.currentTarget))
      if (answer.ok) {
        setState('sent')
        setMessage(answer.message ?? 'Thank you.')
        return
      }
      setErrors(Object.fromEntries(answer.errors.map((e) => [e.field, e.message])))
      setMessage(answer.message ?? 'Some answers need another look.')
      setState('failed')
    } catch {
      setMessage('The form could not be sent. Please try again.')
      setState('failed')
    }
  }

  if (state === 'sent')
    return (
      <p role="status" className="font-display text-2xl leading-snug">
        {message}
      </p>
    )

  return (
    <form className="grid gap-6" onSubmit={submit} noValidate>
      {fields
        .filter((field) => shown(field, answers))
        .map((field) => {
          const id = `field-${field.alias}`
          const error = errors[field.alias]
          const described = [field.help ? `${id}-help` : '', error ? `${id}-error` : '']
            .filter(Boolean)
            .join(' ')
          const common = {
            id,
            name: field.alias,
            required: field.mandatory,
            'aria-invalid': error ? true : undefined,
            'aria-describedby': described || undefined,
            className: field.input === 'checkbox' ? undefined : 'form-field',
          }
          const control =
            field.input === 'textarea' ? (
              <textarea
                {...common}
                rows={5}
                placeholder={PLACEHOLDERS[field.alias]}
                value={answers[field.alias]}
                onChange={(e) => set(field.alias, e.target.value)}
              />
            ) : field.input === 'dropdown' ? (
              <select
                {...common}
                value={answers[field.alias]}
                onChange={(e) => set(field.alias, e.target.value)}
              >
                {(field.choices ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.input === 'checkbox' ? (
              <input
                {...common}
                className="mt-1 size-4 shrink-0 accent-brass-deep"
                type="checkbox"
                value="true"
                checked={answers[field.alias] === 'true'}
                onChange={(e) => set(field.alias, e.target.checked ? 'true' : '')}
              />
            ) : (
              <input
                {...common}
                type={field.input === 'email' ? 'email' : 'text'}
                autoComplete={field.autocomplete}
                placeholder={PLACEHOLDERS[field.alias]}
                value={answers[field.alias]}
                onChange={(e) => set(field.alias, e.target.value)}
              />
            )
          return (
            <div className="grid gap-2" key={field.alias}>
              {field.input === 'checkbox' ? (
                <label htmlFor={id} className="flex items-start gap-3 text-[0.9375rem] text-ink">
                  {control} {field.caption}
                </label>
              ) : (
                <>
                  <label htmlFor={id} className="caps text-muted">
                    {field.caption}
                  </label>
                  {control}
                </>
              )}
              {field.help ? (
                <p id={`${id}-help`} className="text-sm text-muted">
                  {field.help}
                </p>
              ) : null}
              {error ? (
                <p id={`${id}-error`} className="text-sm text-wine">
                  {error}
                </p>
              ) : null}
            </div>
          )
        })}
      <input type="text" name={form.submit.honeypot} tabIndex={-1} autoComplete="off" hidden />
      {state === 'failed' ? (
        <p role="alert" className="border border-wine bg-wine/5 p-4 text-wine">
          {message}
        </p>
      ) : null}
      <button
        className="caps mt-2 min-h-11 cursor-pointer justify-self-start bg-ink px-6 text-foam hover:bg-brass-deep disabled:cursor-wait disabled:opacity-60 motion-safe:transition-colors"
        type="submit"
        disabled={state === 'sending'}
      >
        Send message
      </button>
    </form>
  )
}
