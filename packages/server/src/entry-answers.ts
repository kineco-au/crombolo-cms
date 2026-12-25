/**
 * What a form's post or an entry was sent, checked by its fields, and what may be sent on of it
 * (stories 742, 743 and 746). Kept apart from `site-entries.ts`, which keeps the entry, as a
 * workspace's process checks a post and keeps none.
 */
import {
  type AskedField,
  checkAnswers,
  DEFAULT_UPLOAD_SETTINGS,
  type FormFieldError,
  type FormValueToStore,
  isUploadAllowed,
  type SubmittedValues,
  type UploadSettings,
} from '@crombolo/core'
import { type EntryAsked, type EntrySent, isCarriedFile } from '@crombolo/render'

export const FULL = 'This form is no longer accepting entries.'
/** What a password's field is called, `confirmPassword` as well: never kept, whatever asks. */
export const PASSWORD = /password$/i

/**
 * An entry as it may be sent on (story 746): what each field was answered, in the form's order,
 * and never a password. Pure.
 */
export function entrySent(
  of: Omit<EntrySent, 'fields'>,
  fields: readonly AskedField[],
  values: readonly FormValueToStore[],
): EntrySent {
  const answered = new Map(values.map((value) => [value.fieldAlias, value]))
  return {
    ...of,
    fields: fields
      .filter(({ alias, input }) => input !== 'password' && !PASSWORD.test(alias))
      .map(({ alias, caption, input, sensitive }) => {
        const answer = answered.get(alias)
        return {
          alias,
          caption: caption || alias,
          input,
          sensitive,
          ...(answer ? { values: answer.values } : {}),
          ...(answer?.labels ? { labels: answer.labels } : {}),
        }
      }),
  }
}

const extensionOf = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.')
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : ''
}

/** What was sent, as the check takes it: files by name and size, and what is wrong already. */
function sorted(
  { answers, from, unusable }: Pick<EntryAsked, 'answers' | 'from' | 'unusable'>,
  fields: readonly AskedField[],
  uploads: UploadSettings = DEFAULT_UPLOAD_SETTINGS,
) {
  const byAlias = new Map(fields.map((field) => [field.alias, field]))
  const submitted: SubmittedValues = {}
  const sizes: Record<string, number[]> = {}
  const files = new Map<string, File[]>()
  const wrong: FormFieldError[] = []
  for (const alias of unusable ?? []) {
    const field = byAlias.get(alias)
    if (field) wrong.push({ field: alias, message: `${field.caption || alias} is not valid` })
  }
  const push = <T>(into: Record<string, T[]>, alias: string, value: T) => {
    into[alias] = [...(into[alias] ?? []), value]
  }
  for (const [alias, sent] of answers) {
    const field = byAlias.get(alias)
    if (!field) continue
    const file = isCarriedFile(sent) ? fileOf(sent['crombolo:file']) : sent
    if (typeof file === 'string') {
      // An upload posted as text is no upload, and would be shown as a link to anywhere.
      if (field.input === 'upload' && from === 'form') continue
      const plain = field.input === 'date' && !field.time && from === 'values'
      push(submitted, alias, plain ? file.replace(/T.*$/, '') : file)
    } else if (field.input === 'upload') {
      if (file.size === 0) continue
      push(submitted, alias, file.name)
      push(sizes, alias, file.size)
      files.set(alias, [...(files.get(alias) ?? []), file])
      if (!isUploadAllowed(file.name, uploads))
        wrong.push({
          field: alias,
          message: `${field.caption || alias} cannot be a ${extensionOf(file.name)} file`,
        })
    } else if (from === 'values')
      wrong.push({ field: alias, message: `${field.caption || alias} is not valid` })
  }
  return { submitted, sizes, files, wrong }
}

/**
 * What was sent, checked against the fields: what is wrong with each that applies, what to keep,
 * and the files. `only` is the fields a step checks.
 */
export function checkSent(
  fields: readonly AskedField[],
  sent: Pick<EntryAsked, 'answers' | 'from' | 'unusable'>,
  options: { uploads?: UploadSettings; only?: readonly string[] } = {},
) {
  const { submitted, sizes, files, wrong } = sorted(sent, fields, options.uploads)
  const { only } = options
  const checked = checkAnswers(fields, submitted, { sizes, ...(only ? { only } : {}) })
  const errors: FormFieldError[] = [
    ...wrong.filter(
      ({ field }) => checked.applies.includes(field) && (!only || only.includes(field)),
    ),
    ...checked.errors.filter(({ field }) => !wrong.some((w) => w.field === field)),
  ]
  return { errors, applies: checked.applies, values: checked.values, submitted, files }
}

/** A file that crossed from another process by its bytes. */
export const fileOf = ({ name, type, data }: { name: string; type: string; data: string }) =>
  new File([Buffer.from(data, 'base64')], name, { type })
