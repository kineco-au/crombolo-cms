/** What the Approvals section says (story 028). Pure. */

/**
 * How many changes wait for approval: "You have 3 changes waiting for approval".
 * @param {number} count
 * @returns {string}
 */
export function waitingLine(count) {
  if (count === 0) return 'You have no changes waiting for approval.'
  return `You have ${count} ${count === 1 ? 'change' : 'changes'} waiting for approval.`
}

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

/** Where workflows are made: the designer, in Structure. */
export const designerHref = () => {
  const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${base}/section/content/structure/workflows`
}

/** The top of the Inbox, and of its tree (story 542): what waits on the reader. */
export const FOR_YOU = 'For you'

/** What For you says when nothing waits on the reader. */
export const NOTHING_FOR_YOU = 'Nothing is waiting for you.'

/** The Inbox's address: For you, then the requests. */
export const approvalsHref = () => {
  const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${base}/section/inbox/view/approvals`
}
