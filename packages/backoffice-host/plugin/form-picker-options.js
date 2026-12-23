/** The select reserves an empty value for its disabled placeholder. */
export const NO_FORM_VALUE = '@none'

/**
 * @typedef {{ key: string, name: string }} FormSummary
 * @typedef {{ key: string, alias: string, name: string }} MadeForm
 * @typedef {{ key: string, name: string, formKey: string, published: boolean }} LibraryFormItem
 * @typedef {{ key: string, name: string, form: string, published: boolean }} FormElement
 * @typedef {{ name: string, value: string, selected: boolean }} PickerOption
 */

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase()

/** The form a value names, by its key or by its alias. */
const named = (made, value) =>
  made.find((form) => same(form.key, value)) ?? made.find((form) => form.alias === value)

/**
 * Choices for the form picker: the site's forms (story 749), then, until story 752, each Library
 * form. A page saved before Library forms names a form's file itself, which stays selected, shown in
 * the form's own words; a saved choice that has since gone stays too, as unavailable.
 *
 * @param {{ made?: MadeForm[], elements?: FormElement[], forms?: FormSummary[], libraryForms?: LibraryFormItem[] }} from
 * @param {string | undefined} value
 * @returns {PickerOption[]}
 */
export function formPickerOptions(
  { made = [], elements = [], forms = [], libraryForms = [] },
  value,
) {
  const chosen = value ? named(made, value) : undefined
  /** @type {PickerOption[]} */
  const options = [
    { name: 'No form', value: NO_FORM_VALUE, selected: !value },
    ...made
      .map((form) => ({ name: form.name, value: form.key, selected: form === chosen }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ...libraryForms.map((item) => ({
      name: item.published ? item.name : `${item.name} (not published)`,
      value: item.key,
      selected: item.key === value,
    })),
  ]
  if (options.some((option) => option.selected)) return options
  // A Library element a page has named since before 0.109.0 (story 751).
  const element = elements.find((candidate) => same(candidate.key, value))
  if (element) {
    const name = element.published ? element.name : `${element.name} (not published)`
    options.push({ name, value: /** @type {string} */ (value), selected: true })
    return options
  }
  const form = forms.find((candidate) => candidate.key === value)
  options.push({
    name: form ? `${form.name} (the form's own words)` : 'Unavailable form',
    value: /** @type {string} */ (value),
    selected: true,
  })
  return options
}

/**
 * The form a picked value shows: one of the site's, a Library form's, or the form's file a page
 * names itself.
 *
 * @param {{ made?: MadeForm[], elements?: FormElement[], forms?: FormSummary[], libraryForms?: LibraryFormItem[] }} from
 * @param {string | undefined} value
 */
export function pickedForm({ made = [], elements = [], forms = [], libraryForms = [] }, value) {
  if (!value) return undefined
  const one = named(made, value)
  if (one) return { made: one }
  const element = elements.find((candidate) => same(candidate.key, value))
  const shown = element && named(made, element.form)
  if (shown) return { made: shown, element }
  const item = libraryForms.find((candidate) => candidate.key === value)
  const key = item ? item.formKey : value
  const form = forms.find((candidate) => candidate.key === key)
  return form ? { form, library: item } : undefined
}
