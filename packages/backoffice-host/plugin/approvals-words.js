/** What the Approvals section says (story 028). Pure. */

/** What Approvals says while the site has no workflow. */
export const NO_WORKFLOWS = 'You have no approval workflows'

/**
 * What an approval waiting asks for, and at which stage: "Publish. Editorial review, at Editor".
 *
 * @param {{ action: string, workflow: { name: string }, stages: string[] }} item
 * @param {string} [times] when it asked for, already in words
 */
export const asksFor = ({ action, workflow, stages }, times = '') => {
  const what = times || (action === 'unpublish' ? 'Take down' : 'Publish')
  const at = stages.length > 0 ? `, at ${stages.join(', ')}` : ''
  return `${what}. ${workflow.name}${at}`
}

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

/** A page's Workflow tab: the editor's route is `edit/<key>/<variant>/view/<tab>`. */
export const workflowTabHref = (key, variant) => {
  const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${base}/section/content/workspace/document/edit/${key}/${encodeURIComponent(variant ?? 'invariant')}/view/workflow`
}
