/** A workflow as someone's request gives it, looked over before its file is written (story 1236). */
import type { SchemaProblem } from './model.ts'

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

/** What is wrong with a list, or undefined: it is asked for even where it would be empty. */
function listProblem(held: Record<string, unknown>, key: string): string | undefined {
  const value = held[key]
  if (value === undefined || value === null)
    return key === 'approvers'
      ? 'has no approvers, the user groups it asks'
      : `has no ${key}, which may be an empty list`
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? undefined
    : `gives ${key} as something other than a list of names`
}

function stageProblems(given: unknown, i: number): string[] {
  const stage = record(given)
  if (!stage) return [`stage ${i + 1} is not a stage`]
  const named = typeof stage.alias === 'string' && stage.alias !== ''
  const said = named ? `the stage “${stage.alias}”` : `stage ${i + 1}`
  const at = record(stage.position)
  return [
    ...(named ? [] : ['has no alias']),
    ...['approvers', 'next'].flatMap((key) => listProblem(stage, key) ?? []),
    ...(stage.position == null || (typeof at?.x === 'number' && typeof at.y === 'number')
      ? []
      : ['has a position without an x and a y']),
  ].map((problem) => `${said} ${problem}`)
}

function coverProblems(given: unknown): string[] {
  const covers = record(given)
  if (!covers) return ['the workflow has no appliesTo, which says what it covers']
  return ['branches', 'contentTypes', ...(covers.kinds == null ? [] : ['kinds'])]
    .flatMap((key) => listProblem(covers, key) ?? [])
    .map((problem) => `the workflow’s appliesTo ${problem}`)
}

/**
 * The parts a given workflow lacks, or has as something else, in words. What a file may leave
 * out besides these is given its default as the file is read. Pure.
 */
export function workflowPartProblems(given: unknown, file: string): SchemaProblem[] {
  const workflow = record(given)
  if (!workflow) return [{ file, path: 'workflow', message: 'the workflow is missing' }]
  const at = (path: string) => (message: string) => ({ file, path, message })
  return [
    ...(typeof workflow.name === 'string' && workflow.name
      ? []
      : [at('workflow.name')('the workflow has no name')]),
    ...coverProblems(workflow.appliesTo).map(at('workflow.applies-to')),
    ...(Array.isArray(workflow.stages)
      ? workflow.stages.flatMap((stage, i) => stageProblems(stage, i).map(at(`stage[${i}]`)))
      : [at('workflow.stages')('the workflow has no stages, which is a list')]),
  ]
}

/** Those problems as one message of sentences. Pure. */
export const problemsSaid = (problems: readonly SchemaProblem[]): string =>
  problems.map(({ message }) => `${message.charAt(0).toUpperCase()}${message.slice(1)}.`).join(' ')
