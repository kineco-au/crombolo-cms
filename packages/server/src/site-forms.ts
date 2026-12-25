/**
 * The forms `defineForm` makes (story 741), as each generation of the views says them, and
 * the signed field each carries. `docs/forms.md`, "A form as a component".
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { ActionForm, FormValue } from '@crombolo/common'
import { FORM_HONEYPOT_FIELD, type SiteForms, type SubmittedValues } from '@crombolo/core'
import {
  actionOfForm,
  type FormMarkup,
  formActionProblem,
  formMarkupProblems,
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
} from '@crombolo/schema/reading'
import { PASSWORD } from './entry-answers.ts'
import { hmac, sameSignature } from './preview-tokens.ts'
import { openSecret, sealSecret } from './secrets.ts'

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
  const load = async (file: string, name = 'default') =>
    (
      (await import(`${resolve(options.componentsDir, file)}?check=${Date.now()}`)) as Record<
        string,
        unknown
      >
    )[name]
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
      component = await load(form.file, form.component)
    } catch (error) {
      add(`It does not load: ${(error as Error).message.trim()}`)
      continue
    }
    const problem = formActionProblem(form, actionOfForm(component))
    if (problem) add(problem)
    for (const message of await formMarkupProblems(form, component, markup)) add(message)
  }
  return findings
}

// ------------------------------------------------------------------ the signed field

const formKey = (secret: string) => hmac(secret, 'crombolo/action-form')
/** A site need not have a `CROMBOLO_SECRET_KEY`, so what is sealed here is by a key of its own. */
const valuesKey = (secret: string) => hmac(secret, 'crombolo/action-form-values')

/** Signed together with where it was drawn, so that a workspace's form is no form of Main's. */
const signature = (secret: string, payload: string, place: string | undefined) =>
  hmac(formKey(secret), `${payload}|${place ?? ''}`)

/**
 * The signed field a drawn form carries: which form it is, and when and how it was drawn. `place`
 * is the field beside it that says where; a form the live site drew has none.
 */
export function signActionForm(secret: string, form: ActionForm, place?: string): string {
  const { form: f, instance: n, at: t, culture: c, values } = form
  // Sealed, as an address an editor wrote would be read in the page's source.
  const v = values && sealSecret(JSON.stringify(values), valuesKey(secret))
  const payload = Buffer.from(JSON.stringify({ f, n, t, c, v })).toString('base64url')
  return `${payload}.${signature(secret, payload, place)}`
}

/** The form a field signed here names; undefined for one that does not verify beside `place`. */
export function readActionForm(
  secret: string,
  value: string,
  place?: string,
): ActionForm | undefined {
  const [payload, signed, ...rest] = value.split('.')
  if (!payload || !signed || rest.length > 0) return undefined
  if (!sameSignature(signature(secret, payload, place), signed)) return undefined
  try {
    const { f, n, t, c, v } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
      string,
      unknown
    >
    if (typeof f !== 'string' || typeof n !== 'number' || typeof t !== 'number') return undefined
    const values =
      typeof v === 'string'
        ? (JSON.parse(openSecret(v, valuesKey(secret))) as Record<string, FormValue>)
        : undefined
    return {
      form: f,
      instance: n,
      at: t,
      culture: typeof c === 'string' ? c : null,
      ...(values ? { values } : {}),
    }
  } catch {
    return undefined
  }
}

// ------------------------------------------------------------------ what was typed

/** What a form shows again after a refusal, by field: every answer but a password, and no files. */
export function typedIn(form: FormData): SubmittedValues {
  const typed: SubmittedValues = {}
  for (const [name, value] of form) {
    if (typeof value !== 'string' || PASSWORD.test(name) || name === FORM_HONEYPOT_FIELD) continue
    const list = Object.hasOwn(typed, name) ? typed[name] : undefined
    if (list) list.push(value)
    else Object.defineProperty(typed, name, { value: [value], enumerable: true, writable: true })
  }
  return typed
}
