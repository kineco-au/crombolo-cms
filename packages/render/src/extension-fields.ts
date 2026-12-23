/**
 * What draws and checks a form's fields that an extension makes (story 750): the node, which
 * runs the extensions, or, in a workspace's own process, the node asked. `docs/forms.md`,
 * "A field from an extension".
 */
import type { ExtensionFieldStores, ExtensionFieldValue, NamedExtensionField } from '@crombolo/core'

/** What an extension's input is drawn from. */
export interface ExtensionFieldInput {
  /** The name its answer must be sent under. */
  name: string
  /** The input's id, which its label is for. */
  id: string
  /** What was typed, on a form that was refused; undefined on one not sent yet. */
  value: ExtensionFieldValue | undefined
  /** Whether it must be answered: false while a condition hides it. */
  required: boolean
  /** Whether what was typed was refused. */
  invalid: boolean
  /** The ids of its help and its message, for `aria-describedby`. */
  describedBy?: string
  autocomplete?: string
}

/** Whether a field can be asked now: what it stores, or why it cannot. */
export type ExtensionFieldReady =
  | { stores: ExtensionFieldStores; unavailable?: undefined }
  | { unavailable: string }

export interface ExtensionFieldsPort {
  /** Each as it stands now, in their order. */
  ready(fields: readonly NamedExtensionField[]): Promise<ExtensionFieldReady[]>
  /** The input's HTML, with no script in it; throws where the extension did not draw it. */
  draw(field: NamedExtensionField, input: ExtensionFieldInput): Promise<string>
  /**
   * What is wrong with an answer of the kind the field stores; undefined for one the extension
   * takes. One it could not check, or not in time, is never taken.
   */
  check(field: NamedExtensionField, value: ExtensionFieldValue): Promise<string | undefined>
}

/** Where nothing runs an extension: none of its fields can be asked. */
export const NO_EXTENSION_FIELDS: ExtensionFieldsPort = {
  ready: async (fields) => fields.map(({ name }) => ({ unavailable: `"${name}" is not here.` })),
  draw: async () => {
    throw new Error('No extension runs here.')
  },
  check: async () => EXTENSION_FIELD_UNCHECKED,
}

/** Told of an answer whose check failed or ran out of time. */
export const EXTENSION_FIELD_UNCHECKED = 'This could not be checked. Please try again.'
