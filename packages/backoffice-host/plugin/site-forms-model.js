/**
 * Story 747: the forms that are components, as the back office shows them: where one opens,
 * what *New form* asks for, and what a form's panel says. Pure.
 */
import { camelAlias } from './alias-model.js'

const FORMS_HREF = 'section/content/structure/forms'

/** Where a form's file opens, by its path under `components/`. */
export const siteFormHref = (path) => `${FORMS_HREF}?file=${encodeURIComponent(path)}`

/**
 * What the address of the list of forms asks for: the file to open, or the folder a new form goes
 * in. Undefined for any other page's address, whatever it asks.
 *
 * @param {{ pathname: string, search: string }} at
 * @returns {{ file?: string, folder?: string } | undefined}
 */
export function askedOfForms({ pathname, search }) {
  if (!pathname.replace(/\/$/, '').endsWith(`/${FORMS_HREF}`)) return undefined
  const asked = new URLSearchParams(search)
  return { file: asked.get('file') ?? undefined, folder: asked.get('new') ?? undefined }
}

/** How the workspace's marks name a form's file. */
export const markedAs = (path) => `/${path}`

/** What a form that names no action does, first among the actions. */
export const KEEP_ENTRIES = 'Keep the entries'

/** The actions offered over a type: those written for it, and those written for none. */
export const actionsFor = (actions, type) =>
  (actions ?? []).filter((action) => action.type === null || action.type === type?.alias)

/** Whether a type's fields are ticked one by one, being one that editors also use. */
export const asksWhich = (type) => Boolean(type) && type.kind !== 'form'

/** A member's e-mail address, as the rest of the back office writes it. */
export const fieldName = (type, field) =>
  type.kind === 'member' && field.alias === 'email' ? 'E-mail' : field.name

/** Whether what is asked for can be made: a name, a type and, over one editors use, a field. */
export const mayMake = ({ name, type, fields }) =>
  Boolean(camelAlias(name) && type) && (!asksWhich(type) || fields.length > 0)

/** What making it sends: its alias is its name's, and a form's type takes no fields. */
export const askedOf = ({ name, type, fields, action, folder }) => ({
  name: name.trim(),
  alias: camelAlias(name),
  type: type.alias,
  folder: folder ?? '',
  ...(asksWhich(type) ? { fields } : {}),
  ...(action ? { action } : {}),
})

/** "1 entry", "14 entries". */
export const entriesCount = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`

/** Where a form's type opens. */
export const formTypeHref = ({ kind, key }) =>
  kind === 'member'
    ? `section/member-management/workspace/member-type/edit/${key}`
    : `section/content/structure/workspace/document-type/edit/${key}`

/** Why a file cannot be read, with its line. */
export const problemWords = ({ line, message }) => `Line ${line}: ${message}`

/** Where a save's refusal points, from its words. */
export const refusalLine = (message) => {
  const line = /\bline (\d+)\b/i.exec(message ?? '')?.[1]
  return line ? { message, line: Number(line) } : undefined
}

/** Files by their names, each once. */
export const namesOf = (paths) => [...new Set(paths.map((path) => path.split('/').pop()))]

/** What is asked before a form's file is deleted, naming what draws it. */
export const deletingWords = (form, usedBy) => ({
  headline: `Delete "${form.file}"?`,
  content:
    usedBy.length > 0
      ? `Used by ${namesOf(usedBy).join(', ')}. Its entries are kept.`
      : 'Its entries are kept.',
  confirmLabel: 'Delete',
})
