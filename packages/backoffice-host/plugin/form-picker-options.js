/** The select reserves an empty value for its disabled placeholder. */
export const NO_FORM_VALUE = '@none'

/**
 * @typedef {{ key: string, alias: string, name: string }} MadeForm
 * @typedef {{ key: string, name: string, form: string, published: boolean }} FormElement
 * @typedef {{ name: string, value: string, selected: boolean }} PickerOption
 */

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase()

/** The form a value names, by its key or by its alias. */
const named = (made, value) =>
  made.find((form) => same(form.key, value)) ?? made.find((form) => form.alias === value)

/**
 * Choices for the form picker: the site's forms (story 749). A Library element a page has named
 * since before 0.109.0 stays selected, and so does a choice that has since gone, as unavailable.
 *
 * @param {{ made?: MadeForm[], elements?: FormElement[] }} from
 * @param {string | undefined} value
 * @returns {PickerOption[]}
 */
export function formPickerOptions({ made = [], elements = [] }, value) {
  const chosen = value ? named(made, value) : undefined
  /** @type {PickerOption[]} */
  const options = [
    { name: 'No form', value: NO_FORM_VALUE, selected: !value },
    ...made
      .map((form) => ({ name: form.name, value: form.key, selected: form === chosen }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ]
  if (!value || chosen) return options
  const element = elements.find((candidate) => same(candidate.key, value))
  const name = !element
    ? 'Unavailable form'
    : element.published
      ? element.name
      : `${element.name} (not published)`
  return [...options, { name, value, selected: true }]
}

/**
 * The form a picked value shows: one of the site's, by itself or by a Library element.
 *
 * @param {{ made?: MadeForm[], elements?: FormElement[] }} from
 * @param {string | undefined} value
 */
export function pickedForm({ made = [], elements = [] }, value) {
  if (!value) return undefined
  const one = named(made, value)
  if (one) return { made: one }
  const element = elements.find((candidate) => same(candidate.key, value))
  const shown = element && named(made, element.form)
  return shown ? { made: shown, element } : undefined
}
