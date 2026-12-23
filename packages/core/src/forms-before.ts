/**
 * Forms as they were written before 0.109.0, each `<alias>.form.ts`, with their code in
 * `handlers/` (story 751): how one is told apart, and whether any may be here still.
 */

let allowed = false

/** For the tests of the forms of before, until story 752 removes both: nothing is refused. */
export const allowFormsBefore = (allow: boolean): void => {
  allowed = allow
}

/** Whether a site may still have them, as those tests' sites do. */
export const mayHoldFormsBefore = (): boolean => allowed

/** The command that converts a site's forms. */
export const CONVERT_FORMS = 'crombolo upgrade check --fix'

const FORM = /(?:^|\/)components\/forms\/.+\.form\.ts$/
const HANDLER = /^(?:site\/|code\/)?handlers\/.+/

/**
 * Why what was made on a release before is not taken: the forms' files among `paths`, or
 * undefined for none.
 */
export function formsBeforeIn(paths: Iterable<string>): string | undefined {
  if (allowed) return undefined
  const found = [...paths].filter((path) => FORM.test(path) || HANDLER.test(path)).sort()
  return found.length === 0
    ? undefined
    : `it holds forms as they were written before 0.109.0, ${found.join(', ')}: upgrade the site it came from first, with \`${CONVERT_FORMS}\` there, and make it again`
}
