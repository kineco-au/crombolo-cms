/** A workspace's types that can't be used as they are, answered with why (story 901). */
import { basename } from 'node:path'
import { problemDetails, problemResponse } from '@crombolo/core'
import { DEFINITION_EXTENSION } from '@crombolo/schema/reading'
import { type DefinitionProblem, DefinitionsRefused, MainMovedOn } from './definition-tree.ts'

const conflict = (operationStatus: string, detail: string): Response =>
  problemResponse(
    problemDetails({
      title: "The workspace can't be saved",
      status: 409,
      detail,
      operationStatus,
      message: detail,
    }),
  )

/** A problem with the type whose definition has it named first (story 904). */
const named = ({ file, message }: DefinitionProblem): string =>
  file.endsWith(DEFINITION_EXTENSION)
    ? `"${basename(file, DEFINITION_EXTENSION)}": ${message}`
    : message

/** The response for definitions refused; undefined for any other error. */
export function definitionsRefusedResponse(error: unknown): Response | undefined {
  if (error instanceof MainMovedOn) return conflict('MainChanged', error.message)
  if (!(error instanceof DefinitionsRefused)) return undefined
  // The pages of a type may not be the person's to see, so none is named.
  return conflict(
    'InvalidDefinitions',
    error.inUse
      ? `${error.inUse.name} is still in use, so it can't be removed.`
      : error.problems.map(named).join(' '),
  )
}
