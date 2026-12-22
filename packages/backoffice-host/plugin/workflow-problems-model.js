/**
 * What is wrong with a workflow, as its designer says it. Pure.
 */

/** A problem with the stages as a whole: none, more than one that comes first, or a loop. */
function describeStages(stages) {
  if (stages.length === 0) return 'Add at least one stage.'
  const firsts = stages
    .filter((stage) => !stages.some((other) => (other.next ?? []).includes(stage.alias)))
    .map((stage) => stage.name || stage.alias)
  return firsts.length > 1
    ? `Connect ${firsts.slice(0, -1).join(', ')} and ${firsts.at(-1)}: only one stage can come first.`
    : 'The stages lead back to each other: remove an arrow.'
}

/**
 * A problem with a workflow in words that name its stage, rather than the file's path
 * (`stage[0].approvers`). Pure.
 */
export function describeProblem(problem, workflow) {
  const at = /^stage\[(\d+)\]\.(\w+)$/.exec(problem.path ?? '')
  const stage = at ? workflow?.stages?.[Number(at[1])] : undefined
  if (!at || !stage) {
    if (problem.path === 'stage') return describeStages(workflow?.stages ?? [])
    const said = problem.message ?? ''
    return said ? `${said[0].toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}` : ''
  }
  const name = stage.name || stage.alias
  switch (at[2]) {
    case 'approvers':
      return `${name} needs at least one group to approve it.`
    case 'alias':
      return `Two stages have the alias "${stage.alias}": give one of them another.`
    case 'next': {
      const gone = /"([^"]+)"/.exec(problem.message ?? '')?.[1]
      return `${name} leads to ${gone ? `"${gone}", ` : 'a stage '}which isn't a stage any more.`
    }
    case 'required':
      return `${name}: at least one person must approve it.`
    default:
      return `${name}: ${problem.message}`
  }
}

/** Which stage and field a problem is about, or undefined. Pure. */
export const problemAt = (problem) => {
  const at = /^stage\[(\d+)\]\.(\w+)$/.exec(problem.path ?? '')
  return at ? { index: Number(at[1]), field: at[2] } : undefined
}

/** What the browser can see is wrong before asking the server. Pure. */
export function localProblems(workflow) {
  return (workflow?.stages ?? []).flatMap((stage, i) =>
    (stage.approvers ?? []).length === 0
      ? [{ path: `stage[${i}].approvers`, message: 'a stage needs an approver group' }]
      : [],
  )
}
