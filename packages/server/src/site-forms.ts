/**
 * The forms `defineForm` makes (story 741), as each generation of the views says them, and
 * the check of one step of one. `docs/forms.md`, "A form as a component".
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { type ActionForm, KEEP_ENTRIES_ACTION, type Ok, Outcome, ok } from '@crombolo/common'
import {
  checkAnswers,
  DEFAULT_UPLOAD_SETTINGS,
  extensionOf,
  isUploadAllowed,
  type SiteForms,
  type SubmittedValues,
  type UploadSettings,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'
import {
  type FormMarkup,
  formMarkupProblems,
  type PublishedCache,
  type SnapshotTransform,
} from '@crombolo/render'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  FORM_SOURCES_DIR,
  FORMS_DIR,
  loadSchemaDirectory,
  MEMBER_TYPES_DIR,
  type SchemaSet,
  siteFormsIn,
  withoutFormTypes,
} from '@crombolo/schema'
import { hmac, sameSignature } from './preview-tokens.ts'

// ------------------------------------------------------------------ what they say

/** How long it is before the files the forms are read from are looked at again. */
const LOOK_MS = 1000

/** Every file under some folders as it stands: its path, size and when it was written. */
function standing(dirs: readonly string[]): string {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else {
        const file = statSync(path, { throwIfNoEntry: false })
        out.push(`${path} ${file?.size} ${file?.mtimeMs}`)
      }
    }
  }
  for (const dir of dirs) walk(dir)
  return out.join('\n')
}

/**
 * What the forms under a folder of components say, kept until a file they are read from
 * changes: a form, a type, or one of the site's member types, which are not among the views.
 */
export function siteFormsReader(schemaDir: string, lookMs = LOOK_MS) {
  let kept: { dir: string; at: number; files: string; said: SiteForms } | undefined
  return (componentsDir: string): SiteForms => {
    const same = kept?.dir === componentsDir ? kept : undefined
    if (same && Date.now() - same.at < lookMs) return same.said
    const files = standing([
      join(schemaDir, MEMBER_TYPES_DIR),
      ...[FORMS_DIR, CONTENT_TYPES_DIR, DATA_TYPES_DIR].map((dir) => join(componentsDir, dir)),
    ])
    if (same?.files === files) {
      same.at = Date.now()
      return same.said
    }
    const said = siteFormsIn(
      componentsDir,
      () => loadSchemaDirectory(schemaDir, { componentsDir }).set,
    )
    kept = { dir: componentsDir, at: Date.now(), files, said }
    return said
  }
}

export type SiteFormsReader = ReturnType<typeof siteFormsReader>

/**
 * A form's file as a generation of the views holds it: without the types it imports, which are
 * read and not run, and may not be among the views. What was written is kept beside it.
 */
export function formTransform(key: string, bytes: Uint8Array): SnapshotTransform | undefined {
  if (!key.startsWith(`${FORMS_DIR}/`) || !key.endsWith('.tsx')) return undefined
  const source = withoutFormTypes(new TextDecoder().decode(bytes))
  if (source === undefined) return undefined
  return { bytes: new TextEncoder().encode(source), beside: `${FORM_SOURCES_DIR}/${key}` }
}

/** One problem with a form, at its file by its path in the site. */
export interface SiteFormFinding {
  file: string
  line: number
  message: string
}

/**
 * What is wrong with a site's forms: one that cannot be read, that names an action there is
 * not, or whose markup leaves out what must be answered.
 */
export async function siteFormFindings(options: {
  componentsDir: string
  siteDir: string
  set: SchemaSet | (() => SchemaSet)
  /** The ids of the site's actions, where they loaded. */
  actions?: readonly string[]
}): Promise<SiteFormFinding[]> {
  const { forms, problems } = siteFormsIn(options.componentsDir, options.set)
  const shown = (file: string) => relative(options.siteDir, join(options.componentsDir, file))
  const findings = problems.map((one) => ({ ...one, file: shown(one.file) }))
  // By its path, not its file: URL, which answers with the module from before an edit.
  const load = async (file: string) =>
    (
      (await import(`${resolve(options.componentsDir, file)}?check=${Date.now()}`)) as {
        default?: unknown
      }
    ).default
  const alone = join(FORMS_DIR, 'default.tsx')
  const shared =
    forms.some((form) => !form.markup) && existsSync(join(options.componentsDir, alone))
      ? await load(alone).catch(() => undefined)
      : undefined
  const markup = typeof shared === 'function' ? (shared as FormMarkup) : undefined
  for (const form of forms) {
    const add = (message: string) =>
      findings.push({ file: shown(form.file), line: form.line, message })
    if (form.action && options.actions && !options.actions.includes(form.action))
      add(`There is no action "${form.action}".`)
    let component: unknown
    try {
      component = await load(form.file)
    } catch (error) {
      add(`It does not load: ${(error as Error).message.trim()}`)
      continue
    }
    for (const message of await formMarkupProblems(form, component, markup)) add(message)
  }
  return findings
}

// ------------------------------------------------------------------ the signed field

const formKey = (secret: string) => hmac(secret, 'crombolo/action-form')

/** The signed field a drawn form carries: which form it is, and when and how it was drawn. */
export function signActionForm(secret: string, form: ActionForm): string {
  const payload = Buffer.from(
    JSON.stringify({ f: form.form, n: form.instance, t: form.at, c: form.culture }),
  ).toString('base64url')
  return `${payload}.${hmac(formKey(secret), payload)}`
}

/** The form a field signed here names; undefined for one that does not verify. */
export function readActionForm(secret: string, value: string): ActionForm | undefined {
  const [payload, signature, ...rest] = value.split('.')
  if (!payload || !signature || rest.length > 0) return undefined
  if (!sameSignature(hmac(formKey(secret), payload), signature)) return undefined
  try {
    const { f, n, t, c } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
      string,
      unknown
    >
    if (typeof f !== 'string' || typeof n !== 'number' || typeof t !== 'number') return undefined
    return { form: f, instance: n, at: t, culture: typeof c === 'string' ? c : null }
  } catch {
    return undefined
  }
}

// ------------------------------------------------------------------ one step

/** What a post's form says beside its answers. */
export interface ActionPost {
  form: ActionForm
  /** The fields to check, for a step going forward; nothing is sent. */
  step?: string[]
}

/** What was typed, by field; an upload is its files' names. */
export function answersIn(form: FormData): {
  answers: SubmittedValues
  sizes: Record<string, number[]>
} {
  const answers: SubmittedValues = {}
  const sizes: Record<string, number[]> = {}
  const add = <T>(to: Record<string, T[]>, name: string, value: T) => {
    const list = Object.hasOwn(to, name) ? to[name] : undefined
    if (list) list.push(value)
    else Object.defineProperty(to, name, { value: [value], enumerable: true, writable: true })
  }
  for (const [name, value] of form)
    if (typeof value === 'string') add(answers, name, value)
    else if (value.size > 0 || value.name) {
      add(answers, name, value.name)
      add(sizes, name, value.size)
    }
  return { answers, sizes }
}

/**
 * Whether the fields of one step are answered as they must be: the same check a whole post
 * has, of those fields alone, against every answer so far. It stores and runs nothing.
 */
export async function checkFormStep(
  deps: { said: SiteForms; cache: PublishedCache; uploads?: UploadSettings },
  action: string,
  post: ActionPost,
  data: FormData,
): Promise<Ok<undefined> | Outcome> {
  const form = deps.said.forms.find((one) => one.alias === post.form.form)
  if (!form || (form.action ?? KEEP_ENTRIES_ACTION) !== action)
    return Outcome.notFound('This form is no longer here.')
  const tools = await deps.cache.fieldTools(post.form.culture)
  const fields = withFieldWords(withFieldChoices(form.fields, tools.choices), tools.word)
  const { answers, sizes } = answersIn(data)
  const only = post.step ?? []
  const { errors, applies } = checkAnswers(fields, answers, { only, sizes })
  const refused = fields
    .filter(({ alias, input }) => input === 'upload' && only.includes(alias))
    .filter(({ alias }) => applies.includes(alias))
    .flatMap(({ alias, caption }) =>
      (answers[alias] ?? [])
        .filter((name) => name && !isUploadAllowed(name, deps.uploads ?? DEFAULT_UPLOAD_SETTINGS))
        .map((name) => ({
          field: alias,
          message: `${caption} cannot be a .${extensionOf(name)} file`,
        })),
    )
  const all = [...errors, ...refused]
  return all.length > 0 ? Outcome.unprocessableContent(all) : ok(undefined)
}
