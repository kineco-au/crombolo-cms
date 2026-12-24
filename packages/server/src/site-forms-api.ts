/**
 * Story 747: `<plugin>/api/site-forms`, what the back office asks of the forms that are
 * components: what *New form* offers, and its making; and a form's file with what its panel says
 * of it, as it is kept or as it is being changed. The file is saved, and deleted, through the
 * components' file API, as any component's is. `docs/forms.md`, "New form".
 */
import { posix } from 'node:path'
import {
  EXTENSION_FIELD_INPUTS,
  extensionFieldName,
  type OfferedExtensionField,
  type StoresOf,
} from '@crombolo/core'
import {
  BUILTIN_DATA_TYPES,
  dataTypeKeyFor,
  EXTENSION_FIELD_TYPE,
  FORMS_DIR,
  fieldsLeftOut,
  formFilesAmong,
  inputOf,
  type SchemaSet,
  siteFormsAmong,
  typeKeyFor,
} from '@crombolo/schema'
import { entryFormKey } from './entry-forms.ts'
import { extensionFieldsNamed } from './extension-offers.ts'
import {
  type FormsPlace,
  formUsers,
  moduleOfAction,
  newFormChoices,
  newSiteForm,
} from './new-forms.ts'

/** What a form's panel says of its file; `problem` where it cannot be read. */
export interface FormPanel {
  form?: {
    alias: string
    name: string
    type: { alias: string; name: string; kind: string; key: string }
    /** The action it is sent to, with its module by its path under `actions/`. */
    action: { id: string; module: string | null } | null
    fields: Array<{ alias: string; placed: boolean }>
    /** What its entries are kept under, and how many; null for someone who may not read them. */
    entries: { key: string; count: number } | null
  }
  problem?: { line: number; message: string }
}

export interface SiteFormsCall {
  place: FormsPlace
  /** Why forms cannot be changed here by this person; null where they can. */
  readOnlyBecause: string | null
  /** The extensions whose fields may be asked for here (story 750). */
  extensions?: readonly OfferingExtension[]
  /** What an extension's field stores, its extension here or gone. */
  storesOf?: StoresOf
  /** How many entries a form has, for someone who may read them. */
  entries?: (key: string) => Promise<number>
  /** Writes a new file, by its path under `components/`; answers why not, where it cannot. */
  write: (path: string, content: string) => Promise<string | undefined>
}

/** The forms that are components, as Components' tree and the list of forms show them. */
export function listSiteForms(files: ReadonlyMap<string, string>, set: SchemaSet) {
  const { forms } = siteFormsAmong(formFilesAmong(files), set)
  return [...formFilesAmong(files).keys()].map((path) => {
    const said = forms.find((form) => form.file === path)
    return {
      alias: posix.basename(path, '.tsx'),
      file: posix.basename(path),
      path,
      folder: posix.dirname(path).slice(FORMS_DIR.length + 1),
      // Null for one that cannot be read, which its editor says why.
      name: said?.name ?? null,
      // What its entries are kept under, and a picker stores.
      key: said ? entryFormKey(said) : null,
      fieldCount: said?.fields.length ?? null,
    }
  })
}

/** An extension whose fields a form's type may name, as a person calls it. */
export interface OfferingExtension {
  name: string
  fields: readonly OfferedExtensionField[]
}

/**
 * The data types a visitor can fill in, each with its input, for a field of a form's type; then
 * the fields the site's extensions offer, by name in place of a data type's key, each with the
 * settings it takes and the data type it is kept as (story 750); then those the site's types name
 * that no extension offers here now, each read as what it stored.
 */
export function listFormInputs(
  set: SchemaSet,
  extensions: readonly OfferingExtension[] = [],
  storesOf: StoresOf = () => undefined,
) {
  const dataType = dataTypeKeyFor(EXTENSION_FIELD_TYPE)
  const offered = new Set(extensions.flatMap(({ fields }) => fields.map(({ name }) => name)))
  const gone = extensionFieldsNamed(set).filter((name) => !offered.has(name))
  return [
    ...dataTypeInputs(set),
    ...extensions.flatMap(({ name: extension, fields }) =>
      fields.map(({ name, label, stores, settings }) => ({
        key: name,
        alias: name,
        name: label,
        input: EXTENSION_FIELD_INPUTS[stores],
        extension,
        settings,
        dataType,
      })),
    ),
    ...gone.map((name) => ({
      key: name,
      alias: name,
      name,
      input: EXTENSION_FIELD_INPUTS[storesOf(name) ?? 'string'],
      extension: extensionFieldName(name)?.extension,
      unavailable: true,
      settings: [],
      dataType,
    })),
  ]
}

function dataTypeInputs(set: SchemaSet) {
  const own = new Set(set.dataTypes.map((dataType) => dataType.alias))
  return [...set.dataTypes, ...BUILTIN_DATA_TYPES.filter(({ alias }) => !own.has(alias))]
    .flatMap((dataType) => {
      const input = inputOf(set, { type: dataType.alias })
      if (!input) return []
      const { alias, name } = dataType
      return [{ key: dataType.key ?? dataTypeKeyFor(alias), alias, name, input }]
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** What a form says, read from its text and never run. */
export async function formPanel(
  call: SiteFormsCall,
  path: string,
  content: string,
): Promise<FormPanel> {
  const files = formFilesAmong(new Map([...call.place.files, [path, content]]))
  if (!files.has(path))
    return { problem: { line: 1, message: 'This file makes no form: it calls no `defineForm`.' } }
  const { forms, problems } = siteFormsAmong(files, call.place.loaded.set)
  const problem = problems.find((one) => one.file === path)
  if (problem) return { problem: { line: problem.line, message: problem.message } }
  const form = forms.find((one) => one.file === path)
  if (!form) return {}
  const left = new Set(fieldsLeftOut(content, form))
  const { alias, name, kind, said } = form.type
  const key = form.key ?? form.alias
  return {
    form: {
      alias: form.alias,
      name: form.name,
      type: {
        alias,
        name,
        kind,
        key: said.key ?? typeKeyFor(kind === 'member' ? 'member' : 'document', alias),
      },
      action: form.action
        ? { id: form.action, module: moduleOfAction(call.place.files, form.action) ?? null }
        : null,
      fields: form.fields.map((field) => ({ alias: field.alias, placed: !left.has(field.alias) })),
      entries: call.entries ? { key, count: await call.entries(key) } : null,
    },
  }
}

const STATUS = { invalid: 400, notFound: 404, conflict: 409 } as const
const isFormPath = (path: unknown): path is string =>
  typeof path === 'string' && path.startsWith(`${FORMS_DIR}/`) && path.endsWith('.tsx')

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** Answers a call under `api/site-forms/`; undefined for one there is not. */
export async function answerSiteForms(
  request: Request,
  url: URL,
  rest: string,
  call: SiteFormsCall,
): Promise<Response | undefined> {
  const headers = { 'cache-control': 'no-store' }
  const { place, readOnlyBecause } = call
  if (rest === 'new' && request.method === 'GET')
    return Response.json({ ...newFormChoices(place), readOnlyBecause }, { headers })
  if (rest === 'new' && request.method === 'POST') {
    if (readOnlyBecause) return new Response('Forbidden', { status: 403 })
    const asked = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const made = newSiteForm(place, {
      alias: text(asked.alias),
      name: text(asked.name),
      type: text(asked.type),
      folder: text(asked.folder),
      ...(Array.isArray(asked.fields) ? { fields: asked.fields.map(String) } : {}),
      ...(text(asked.action) ? { action: text(asked.action) } : {}),
    })
    if (!made.ok)
      return Response.json({ message: made.message }, { status: STATUS[made.status], headers })
    const refused = await call.write(made.path, made.content)
    return refused === undefined
      ? Response.json({ path: made.path }, { status: 201, headers })
      : Response.json({ message: refused }, { status: 400, headers })
  }
  if (rest === 'inputs' && request.method === 'GET')
    return Response.json(
      { items: listFormInputs(place.loaded.set, call.extensions, call.storesOf) },
      { headers },
    )
  if (rest !== 'file') return undefined
  if (request.method === 'GET') {
    const path = url.searchParams.get('path')
    const content = isFormPath(path) ? place.files.get(path) : undefined
    if (!isFormPath(path) || content === undefined)
      return new Response('Not Found', { status: 404 })
    return Response.json(
      {
        path,
        content,
        readOnlyBecause,
        usedBy: formUsers(place.files, path),
        ...(await formPanel(call, path, content)),
      },
      { headers },
    )
  }
  if (request.method === 'POST') {
    const asked = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    if (!isFormPath(asked.path) || typeof asked.content !== 'string')
      return new Response('Bad Request', { status: 400 })
    return Response.json(await formPanel(call, asked.path, asked.content), { headers })
  }
  return new Response('Method Not Allowed', { status: 405 })
}
