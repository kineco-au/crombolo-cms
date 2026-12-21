/** What the Approvals section says (story 028). Pure. */

/** What Approvals says while the site has no workflow. */
export const NO_WORKFLOWS = 'You have no approval workflows'

/** The link to the designer above the list, for someone who may change workflows. */
export const EDIT_WORKFLOWS = 'Edit workflows'

/** The link to make one, for someone who may. */
export const CREATE_WORKFLOW = 'Create one here'

/** Where workflows are made: the Workflows card in Settings (story 674). */
export const designerHref = () => {
  const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${base}/section/settings/dashboard/workflows`
}
