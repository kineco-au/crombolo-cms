/**
 * A form as its component says it (story 741): its name, its type, what it asks and the
 * action it is sent to, read from `components/forms/` and never run. `docs/forms.md`,
 * "A form as a component".
 */
import type { AskedField, FormTypeSettings } from './form-answers.ts'

/** A field real visitors never see, let alone fill. */
export const FORM_HONEYPOT_FIELD = '_crombolo_hp'

/** The kinds of type a form may be over. */
export type FormOverKind = 'form' | 'page' | 'block' | 'member'

export interface SiteForm {
  /** Its file's name. */
  alias: string
  /** What its file exports it as, and so its tag: `TableBookings`. */
  component: string
  key?: string
  name: string
  type: {
    alias: string
    name: string
    kind: FormOverKind
    /** What tells its definition from another's: its key, else its own properties, sorted. */
    said: { key?: string; properties: string[] }
  } & FormTypeSettings
  /** What it asks, in order, in the form's own words where it gives them. */
  fields: AskedField[]
  /** The action it is sent to, `bookings.book`; undefined for one that keeps its entries. */
  action?: string
  /** The values a page may hand it, by name (story 749); undefined for one that takes none. */
  values?: string[]
  /** Whether it has markup of its own. */
  markup: boolean
  /** Its file, by its path under `components/`. */
  file: string
  line: number
}

/** A form as a picker hands it to a page (story 749), for `<Form>` to draw. */
export type PickedForm = Pick<SiteForm, 'alias' | 'name' | 'key'>

/** Why a form cannot be used, at its file and line. */
export interface SiteFormProblem {
  /** By its path under `components/`. */
  file: string
  line: number
  message: string
}

export interface SiteForms {
  forms: SiteForm[]
  problems: SiteFormProblem[]
}

/** The form a key or an alias names: what a form picker stores, and what an app asks for. */
export function siteFormNamed(
  { forms }: Pick<SiteForms, 'forms'>,
  keyOrAlias: string,
): SiteForm | undefined {
  const key = keyOrAlias.toLowerCase()
  return (
    forms.find((form) => form.key?.toLowerCase() === key) ??
    forms.find((form) => form.alias === keyOrAlias)
  )
}

/** What a member has that is not a property of their type, which a form over it may ask. */
export const ACCOUNT_FIELDS: readonly AskedField[] = [
  {
    alias: 'name',
    input: 'text',
    kind: 'string',
    caption: 'Name',
    mandatory: true,
    sensitive: false,
    autocomplete: 'name',
  },
  {
    alias: 'email',
    input: 'email',
    kind: 'string',
    caption: 'Email address',
    mandatory: true,
    sensitive: false,
    autocomplete: 'email',
  },
  {
    alias: 'username',
    input: 'text',
    kind: 'string',
    caption: 'Sign-in name',
    mandatory: false,
    sensitive: false,
    autocomplete: 'username',
  },
  {
    alias: 'password',
    input: 'password',
    kind: 'string',
    caption: 'Password',
    mandatory: true,
    sensitive: true,
    autocomplete: 'new-password',
  },
]
