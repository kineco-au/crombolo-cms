/**
 * What a page's Info tab says of the workflows covering it (story 692). Pure.
 */
import { layout } from './workflow-graph.js'

/** The stages as the graph draws them, each naming its groups rather than their aliases. */
export const stagesNamed = (workflow) =>
  workflow.stages.map((stage) => ({
    ...stage,
    approvers: stage.approvers.map((group) => group.name || group.alias),
  }))

/** The stages in words, column by column: "Stages: Editors, then Legal and Brand together". */
export function stagesSaid(stages) {
  if (stages.length === 0) return 'No stages'
  const at = layout(stages)
  const columns = new Map()
  for (const stage of stages) {
    const x = at.get(stage.alias)?.x ?? 0
    columns.set(x, [...(columns.get(x) ?? []), stage.name || stage.alias])
  }
  const said = [...columns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, names]) =>
      names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} together`,
    )
  return `Stages: ${said.join(', then ')}`
}

/** "Workflow: Page review". */
export const workflowHeadline = (workflow) => `Workflow: ${workflow.name}`

/** The designer, opened at one workflow. */
export const editWorkflowHref = (designer, alias) =>
  `${designer}?workflow=${encodeURIComponent(alias)}`
