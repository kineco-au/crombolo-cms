/** Whether the workflows a workspace's approval was worked out from are still the ones that apply (story 1306). */
import type { StoredWorkflow } from '@crombolo/data'

const marks = (workflows: readonly StoredWorkflow[]) =>
  workflows
    .map(({ workflow, version }) => JSON.stringify([workflow.key, workflow.alias, version]))
    .sort()

/** Whether the same workflows apply now, each asking what it asked. Their order says nothing. */
export function sameWorkflows(
  then: readonly StoredWorkflow[],
  now: readonly StoredWorkflow[],
): boolean {
  const [was, is] = [marks(then), marks(now)]
  return was.length === is.length && was.every((mark, at) => mark === is[at])
}

const named = ({ workflow }: StoredWorkflow, ref: string) =>
  [workflow.alias, workflow.name, workflow.key].some(
    (each) => each?.toLowerCase() === ref.trim().toLowerCase(),
  )

/** What was asked to be skipped, less what covered it as that was asked and no longer does. */
export function skipStillThere(
  skip: readonly string[],
  then: readonly StoredWorkflow[],
  now: readonly StoredWorkflow[],
): string[] {
  return skip.filter(
    (ref) => !then.some((each) => named(each, ref)) || now.some((each) => named(each, ref)),
  )
}
