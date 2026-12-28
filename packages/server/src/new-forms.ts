/**
 * Story 747: what *New form* offers and writes, for the back office and `crombolo forms new`
 * alike: the types a form may be over, the actions written for each, and the file.
 * `docs/forms.md`, "New form".
 */
import { existsSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { ACTIONS_DIR } from '@crombolo/common'
import { ACCOUNT_FIELDS, type AskedField, formNameTaken, formNameTakenSays } from '@crombolo/core'
import {
  askedFields,
  FORMS_DIR,
  formFilesAmong,
  isExportName,
  type LoadedSchema,
  type SchemaContentType,
  siteFormPath,
  siteFormsAmong,
  siteFormText,
  typeFileKey,
  typeKeyFor,
} from '@crombolo/schema'
import { formActionReader } from './action-interceptions.ts'
import { actionModuleKey, actionNames, isActionPath } from './action-modules.ts'
import { nameFolder } from './definition-folders.ts'

/** A site's definitions and components, Main's or a workspace's. */
export interface FormsPlace {
  loaded: Pick<LoadedSchema, 'set' | 'files' | 'definitions'>
  componentsDir: string
  /** The text of each module under `components/`, by its path there. */
  files: ReadonlyMap<string, string>
}

export type NewFormKind = 'form' | 'member' | 'page' | 'block'

/** A type a form may be over. */
export interface NewFormType {
  alias: string
  name: string
  kind: NewFormKind
  key: string
  /** What to choose from, over a type editors also use; none for a form's type, which asks all it has. */
  fields: Array<{ alias: string; name: string }>
}

/** An action a form may be sent to: `type` is the one it is written for, null for any form's. */
export interface NewFormAction {
  id: string
  type: string | null
}

/** What a type can ask a visitor, a member's account first, in the order a form draws it. */
const fieldsOf = (place: FormsPlace, type: SchemaContentType, kind: NewFormKind): AskedField[] => {
  const asked = askedFields(place.loaded.set, type)
  if (kind !== 'member') return asked
  const account = new Set(ACCOUNT_FIELDS.map((field) => field.alias))
  return [...ACCOUNT_FIELDS, ...asked.filter((field) => !account.has(field.alias))]
}

interface Found {
  type: SchemaContentType
  kind: NewFormKind
  /** Its file, by its path from `components/`. */
  file: string
}

/** Every type a form may be over that is kept in a file, as the file is imported. */
function typesIn(place: FormsPlace): Found[] {
  const { set, files, definitions } = place.loaded
  const found = (type: SchemaContentType, of: 'document' | 'member', kind: NewFormKind) => {
    const file = files.get(typeFileKey(of, type.alias))
    if (!file || !existsSync(file) || definitions.get(file)?.kind === 'composition') return []
    return [{ type, kind, file: relative(place.componentsDir, file).split(sep).join('/') }]
  }
  const byName = (list: readonly SchemaContentType[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name))
  const types = byName(set.contentTypes)
  return [
    ...types.filter((t) => t.formType).flatMap((t) => found(t, 'document', 'form')),
    ...byName(set.memberTypes ?? []).flatMap((t) => found(t, 'member', 'member')),
    ...types
      .filter((t) => !t.formType && !t.isElement)
      .flatMap((t) => found(t, 'document', 'page')),
    ...types.filter((t) => t.isElement).flatMap((t) => found(t, 'document', 'block')),
  ]
}

/** The site's actions made by `formAction`, each with the type it is written for. */
export function formActionsIn(files: ReadonlyMap<string, string>): NewFormAction[] {
  const read = formActionReader(files)
  return actionsIn(files).flatMap(({ id, path, name }) => {
    const made = read(path, name)
    return made ? [{ id, type: made.type }] : []
  })
}

const actionsIn = (files: ReadonlyMap<string, string>) =>
  [...files]
    .filter(([path]) => isActionPath(`components/${path}`))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([path, source]) =>
      actionNames(source).map((name) => ({ id: `${actionModuleKey(path)}.${name}`, path, name })),
    )

/** What *New form* offers: the forms' types, the member types, then the page types, and the actions. */
export function newFormChoices(place: FormsPlace): {
  types: NewFormType[]
  actions: NewFormAction[]
} {
  const types = typesIn(place).flatMap(({ type, kind }): NewFormType[] => {
    if (kind === 'block') return []
    const fields = fieldsOf(place, type, kind)
    if (fields.length === 0) return []
    return [
      {
        alias: type.alias,
        name: type.name,
        kind,
        key: type.key ?? typeKeyFor(kind === 'member' ? 'member' : 'document', type.alias),
        fields:
          kind === 'form' ? [] : fields.map(({ alias, caption }) => ({ alias, name: caption })),
      },
    ]
  })
  return { types, actions: formActionsIn(place.files) }
}

export interface NewFormAsked {
  /** Its file's name. */
  alias: string
  name: string
  type: string
  /** The properties a visitor may fill, over a type editors also use. */
  fields?: readonly string[]
  /** The id of the action it is sent to; without one it keeps its entries. */
  action?: string
  folder?: string
}

export type NewFormResult =
  /** The file, by its path under `components/`, and its text. */
  | { ok: true; path: string; content: string }
  | { ok: false; status: 'invalid' | 'notFound' | 'conflict'; message: string }

const refused = (
  status: 'invalid' | 'notFound' | 'conflict',
  message: string,
): NewFormResult & { ok: false } => ({ ok: false, status, message })

/** The file of the form that has a name already, in any folder. */
function fileNamed(files: ReadonlyMap<string, string>, alias: string): string | undefined {
  const name = `${alias}.tsx`.toLowerCase()
  return [...files.keys()].find(
    (path) => path.startsWith(`${FORMS_DIR}/`) && posix.basename(path).toLowerCase() === name,
  )
}

/** The folders of forms in one, by the files in them, for `nameFolder`. */
const formFoldersIn = (files: ReadonlyMap<string, string>) => (folder: string) => {
  const within = `${posix.join(FORMS_DIR, folder)}/`
  return [...files.keys()].flatMap((path) => {
    const [name, ...rest] = path.startsWith(within) ? path.slice(within.length).split('/') : []
    return name && rest.length > 0 ? [name] : []
  })
}

/** The file of a new form, or why there cannot be one. Writes nothing. */
export function newSiteForm(place: FormsPlace, asked: NewFormAsked): NewFormResult {
  const name = asked.name.trim()
  if (!name) return refused('invalid', 'Give the form a name.')
  const { alias } = asked
  if (!isExportName(alias) || alias.toLowerCase() === 'default')
    return refused(
      'invalid',
      `"${alias || name}" cannot name a form: use letters and digits, as in contactUs.`,
    )
  if (formNameTaken(alias))
    return refused('invalid', `${formNameTakenSays(alias)} Choose another name.`)
  const named = nameFolder(asked.folder ?? '', formFoldersIn(place.files))
  if (!named.ok) return refused(named.status === 'conflict' ? 'conflict' : 'invalid', named.message)
  const folder = named.path
  const present = fileNamed(place.files, alias)
  if (present) return refused('conflict', `There is already a form in components/${present}.`)

  const found = typesIn(place).find(({ type }) => type.alias === asked.type)
  if (!found) return refused('notFound', `There is no type "${asked.type}" a form may be over.`)
  const { type, kind } = found
  const offered = fieldsOf(place, type, kind)
  const chosen = asked.fields ?? []
  if (kind === 'form' && chosen.length > 0)
    return refused('invalid', `"${type.name}" is a form's type: the form asks all it does.`)
  if (kind !== 'form' && chosen.length === 0)
    return refused('invalid', `Choose the fields of "${type.name}" the form asks.`)
  const unknown = chosen.find((one) => !offered.some((field) => field.alias === one))
  if (unknown !== undefined)
    return refused('notFound', `"${type.name}" has no field "${unknown}" a visitor can fill in.`)
  const asks = offered
    .map((field) => field.alias)
    .filter((one) => kind === 'form' || chosen.includes(one))
  if (asks.length === 0) return refused('invalid', `"${type.name}" asks nothing yet.`)

  let action: { name: string; file: string } | undefined
  if (asked.action !== undefined) {
    const named = actionsIn(place.files).find((one) => one.id === asked.action)
    if (!named) return refused('notFound', `There is no action "${asked.action}".`)
    const written = formActionReader(place.files)(named.path, named.name)?.type
    if (written && written !== type.alias)
      return refused('invalid', `The action "${named.id}" is written for the type "${written}".`)
    action = { name: named.name, file: named.path }
  }

  const form = { alias, folder, name, type: { alias: type.alias, file: found.file }, asks }
  const path = siteFormPath(form)
  const content = siteFormText({ ...form, names: kind !== 'form', ...(action ? { action } : {}) })
  const wrong = siteFormsAmong(
    new Map([...formFilesAmong(place.files), [path, content]]),
    place.loaded.set,
  ).problems.find((problem) => problem.file === path)
  return wrong ? refused('invalid', wrong.message) : { ok: true, path, content }
}

/** A form's action module, by its path under `actions/`; undefined for none of that id. */
export function moduleOfAction(files: ReadonlyMap<string, string>, id: string): string | undefined {
  return actionsIn(files)
    .find((one) => one.id === id)
    ?.path.slice(join(ACTIONS_DIR, '/').length)
}

const FROM = /\bfrom\s*(['"])(\.(?:(?!\1)[^\n])+)\1/g

/** The components that import a form's file, by path under `components/`: what draws it. */
export const formUsers = (files: ReadonlyMap<string, string>, path: string): string[] =>
  [...files]
    .filter(([from, source]) =>
      [...source.matchAll(FROM)].some(([, , target]) => {
        const resolved = posix.normalize(posix.join(posix.dirname(from), target as string))
        return from !== path && (resolved === path || `${resolved}.tsx` === path)
      }),
    )
    .map(([from]) => from)
    .sort()
