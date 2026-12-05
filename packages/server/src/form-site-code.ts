/**
 * A form's own code (story 503): handlers and a validator the site writes in
 * `handlers/`, typed by the form they serve, and how the server runs them.
 * See docs/forms.md, "The site's own handlers".
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  allFormFields,
  type FormTypes,
  type FormValueToStore,
  formFieldType,
  type SchemaForm,
} from '@crombolo/core'
import type { FormHandlerRunContext, FormHandlerRunResult } from './form-types.ts'

/** What a site handler is given beside its entry: what a bundle's handler is, less settings. */
export type FormHandlerContext = Omit<FormHandlerRunContext, 'values' | 'labels' | 'settings'>

type FieldList = readonly {
  alias: string
  type: string
  mandatory?: boolean
  condition?: unknown
}[]

/** Each field of a form with whether it may be missing: hidden by a condition, or not mandatory. */
type FieldsOf<F> = F extends { pages: readonly (infer P)[] }
  ? P extends { groups: readonly (infer G)[] }
    ? G extends { fields: infer L extends FieldList }
      ? L[number] extends infer X
        ? X extends { alias: string; type: string }
          ? {
              alias: X['alias']
              type: X['type']
              optional: P extends { condition: object }
                ? true
                : G extends { condition: object }
                  ? true
                  : X extends { condition: object }
                    ? true
                    : X extends { mandatory: true }
                      ? false
                      : X extends { type: 'dataConsent'; mandatory?: undefined }
                        ? false
                        : true
            }
          : never
        : never
      : never
    : never
  : never

/** A field's answer as its type stores it; a bundle's field type reads as text. */
type ValueOf<T> = T extends 'number'
  ? number
  : T extends 'checkbox' | 'dataConsent'
    ? boolean
    : T extends 'multipleChoice' | 'fileUpload'
      ? readonly string[]
      : string

type Presentational = 'titleAndDescription' | 'richText'
type Kept<F> = Exclude<FieldsOf<F>, { type: Presentational }>

/** A form's answers by field alias, typed as each field stores them. */
export type FormValues<F> = {
  readonly [X in Kept<F> as X['optional'] extends false ? X['alias'] : never]: ValueOf<X['type']>
} & {
  readonly [X in Kept<F> as X['optional'] extends false ? never : X['alias']]?: ValueOf<X['type']>
}

/** One submission to a form, as its handlers and its validator read it. */
export interface FormEntry<F> {
  form: { key: string; alias: string; name: string }
  values: FormValues<F>
  /** A choice's label, by field alias, where the field's choices have them. */
  labels: Readonly<Record<string, readonly string[]>>
  /** Undefined until it is stored: always so for a validator. */
  entryId: string | null
}

const KIND = 'crombolo:form-code'

/** A handler the site writes, which a form names in its `handlers`. */
export interface FormHandler {
  readonly [KIND]: 'formHandler'
}

/** A form's check across its answers, which the form names as its `validator`. */
export interface FormValidator {
  readonly [KIND]: 'formValidator'
}

/** A message for the whole form, messages by field alias, or nothing when it passes. */
export type FormValidatorAnswer = string | Readonly<Record<string, string>> | undefined

/** A site handler as the server calls it. */
export type HandlerRun = (
  entry: FormEntry<never>,
  context: FormHandlerContext,
) => FormHandlerRunResult | undefined | Promise<FormHandlerRunResult | undefined>
/** A validator as the server calls it. */
export type ValidatorRun = (
  entry: FormEntry<never>,
) => FormValidatorAnswer | Promise<FormValidatorAnswer>

/**
 * A handler for the form `F`, given each submission typed by its fields. It answers as a
 * bundle's does, or nothing when it is done; a throw is a failure worth retrying.
 */
export function formHandler<F>(
  run: (
    entry: FormEntry<F>,
    context: FormHandlerContext,
  ) => FormHandlerRunResult | undefined | Promise<FormHandlerRunResult | undefined>,
): FormHandler {
  return Object.assign(run, { [KIND]: 'formHandler' as const }) as unknown as FormHandler
}

/** The form `F`'s own check, run after its fields' checks and before anything is stored. */
export function formValidator<F>(
  check: (entry: FormEntry<F>) => FormValidatorAnswer | Promise<FormValidatorAnswer>,
): FormValidator {
  return Object.assign(check, { [KIND]: 'formValidator' as const }) as unknown as FormValidator
}

const truthy = (value: string) => value === 'true' || value === 'on' || value === '1'

/** The stored answers as a form's code reads them: by alias, typed as each field stores them. */
export function formEntryOf(
  form: SchemaForm,
  stored: readonly FormValueToStore[],
  entryId: string | null,
  types?: FormTypes,
): FormEntry<never> {
  const byAlias = new Map(stored.map((value) => [value.fieldAlias, value]))
  const values: Record<string, unknown> = {}
  const labels: Record<string, readonly string[]> = {}
  for (const field of allFormFields(form)) {
    const value = byAlias.get(field.alias)
    if (!value) continue
    if (value.labels) labels[field.alias] = value.labels
    const stores = formFieldType(field.type, types)?.stores ?? 'string'
    if (stores === 'none') continue
    if (stores === 'boolean') values[field.alias] = value.values.some(truthy)
    else if (stores === 'number') {
      const n = Number(value.values[0])
      if (value.values.length > 0 && Number.isFinite(n)) values[field.alias] = n
    } else if (stores === 'strings' || stores === 'files') values[field.alias] = [...value.values]
    else if (value.values.length > 0) values[field.alias] = value.values[0]
  }
  return {
    form: { key: form.key ?? form.alias, alias: form.alias, name: form.name },
    values: values as FormValues<never>,
    labels,
    entryId,
  }
}

/** Loads a form's code, named as its file under `handlers/` and its export (`crm.ts#tellCrm`). */
export async function loadFormCode(
  handlersDir: string,
  ref: string,
  kind: 'formHandler',
): Promise<HandlerRun>
export async function loadFormCode(
  handlersDir: string,
  ref: string,
  kind: 'formValidator',
): Promise<ValidatorRun>
export async function loadFormCode(
  handlersDir: string,
  ref: string,
  kind: 'formHandler' | 'formValidator',
): Promise<HandlerRun | ValidatorRun> {
  const [file = '', name = ''] = ref.split('#')
  const module = (await import(pathToFileURL(join(handlersDir, file)).href)) as Record<
    string,
    unknown
  >
  const found = module[name] as ((...args: never[]) => unknown) & { [KIND]?: string }
  if (typeof found !== 'function' || found[KIND] !== kind)
    throw new Error(`handlers/${file} has no ${kind} called ${name}`)
  return found as unknown as HandlerRun | ValidatorRun
}

/** The handlers `handlers/` exports, for the designer to offer: read, never run. */
export function siteHandlersIn(handlersDir: string): { run: string; name: string }[] {
  if (!existsSync(handlersDir)) return []
  const made = /export\s+const\s+([A-Za-z_$][\w$]*)\b[^=]*=\s*formHandler\s*[<(]/g
  return (readdirSync(handlersDir, { recursive: true }) as string[])
    .filter((name) => /\.(ts|tsx|js)$/.test(name) && !name.endsWith('.d.ts'))
    .sort()
    .flatMap((name) => {
      const file = relative(handlersDir, join(handlersDir, name)).replaceAll('\\', '/')
      return [...readFileSync(join(handlersDir, name), 'utf8').matchAll(made)].map((m) => ({
        run: `${file}#${m[1]}`,
        name: m[1] as string,
      }))
    })
}
