/**
 * Forms as they were written before 0.109.0, each `<alias>.form.ts`, with their code in
 * `handlers/` (story 751): how one is told apart, and what a site's Library forms became.
 */

/** The command that converts a site's forms. */
export const CONVERT_FORMS = 'crombolo upgrade check --fix'

const FORM = /(?:^|\/)components\/forms\/.+\.form\.ts$/
const HANDLER = /^(?:site\/|code\/)?handlers\/.+/

/**
 * Why what was made on a release before is not taken: the forms' files among `paths`, or
 * undefined for none.
 */
export function formsBeforeIn(paths: Iterable<string>): string | undefined {
  const found = [...paths].filter((path) => FORM.test(path) || HANDLER.test(path)).sort()
  return found.length === 0
    ? undefined
    : `it holds forms as they were written before 0.109.0, ${found.join(', ')}: upgrade the site it came from first, with \`${CONVERT_FORMS}\` there, and make it again`
}

/** The key of the element type a site's Library forms become, whatever its alias. */
export const LIBRARY_FORM_BLOCK_KEY = 'ae97bb6a-4f5b-50e6-a44e-f98e2f0d1fa0'

/** Its properties: the form an editor picks, and what each of a Library form's words is now. */
export const LIBRARY_FORM_BLOCK_PROPERTIES: readonly {
  alias: string
  name: string
  description: string
  /** A built-in data type's alias. */
  dataType: string
  /** The property of a Library form it was. */
  was?: string
}[] = [
  { alias: 'form', name: 'Form', description: '', dataType: 'formPicker' },
  {
    alias: 'heading',
    was: 'heading',
    name: 'Heading',
    description: 'Shown above the form.',
    dataType: 'textstring',
  },
  {
    alias: 'introduction',
    was: 'introduction',
    name: 'Introduction',
    description: 'Shown under the heading, before the first field.',
    dataType: 'richtext',
  },
  {
    alias: 'button',
    was: 'submitLabel',
    name: 'Submit button',
    description: "The button's text. Leave empty for the form's own.",
    dataType: 'textstring',
  },
  {
    alias: 'thanks',
    was: 'messageOnSubmit',
    name: 'Thank-you message',
    description: "Shown once the form is sent. Leave empty for the form's own.",
    dataType: 'textarea',
  },
  {
    alias: 'goTo',
    was: 'redirectTo',
    name: 'Page to go to after sending',
    description: 'Shown in place of the thank-you message.',
    dataType: 'contentPicker',
  },
  {
    alias: 'recipients',
    was: 'recipients',
    name: 'E-mail entries to',
    description:
      "Addresses to tell about each entry, separated by commas. Leave empty for the form's own.",
    dataType: 'textstring',
  },
]
