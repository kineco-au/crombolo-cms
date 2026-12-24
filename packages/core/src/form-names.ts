/**
 * The names no form may have (story 780): the remote protocol's own words where it also takes a
 * form's alias, `form-entries/{form}`. Pure. `docs/forms.md`, "Names a form cannot have".
 */
import { CONVERT_FORMS } from './forms-before.ts'

export const TAKEN_FORM_NAMES = [
  'add',
  'all',
  'delete',
  'entry',
  'forms',
  'retry',
  'state',
] as const

export type TakenFormName = (typeof TAKEN_FORM_NAMES)[number]

/** Whether a form may not have this alias, whatever its case, as files are told apart. */
export const formNameTaken = (alias: string): boolean =>
  (TAKEN_FORM_NAMES as readonly string[]).includes(alias.toLowerCase())

export const formNameTakenSays = (alias: string): string =>
  `A form cannot be called "${alias}": Crombolo uses that name itself.`

const DEFINES = /\bimport\s*\{[^}]*\bdefineForm\b[^}]*\}\s*from\s*['"][^'"]+['"]/

/** Whether a component is a form made by `defineForm`. */
export const definesForm = (source: string): boolean => DEFINES.test(source)

const FORM = /(?:^|\/)forms\/(?:.+\/)?([^/]+)\.tsx$/

/** The name a file's path would give a form that no form may have; undefined for any other path. */
export function takenNameAt(path: string): string | undefined {
  const alias = FORM.exec(path)?.[1]
  return alias && formNameTaken(alias) ? alias : undefined
}

/** The same, where the file is a form. */
export const takenNameOf = (path: string, source: string): string | undefined =>
  definesForm(source) ? takenNameAt(path) : undefined

/** Why what holds such a form is not taken from another site; undefined where it may be. */
export function formNameRefusedIn(path: string, source: string): string | undefined {
  const alias = /(?:^|\/)components\/forms\//.test(path) ? takenNameOf(path, source) : undefined
  return (
    alias &&
    `it holds the form "${alias}", ${path}, a name Crombolo uses itself: upgrade the site it came from first, with \`${CONVERT_FORMS}\` there, and make it again`
  )
}
