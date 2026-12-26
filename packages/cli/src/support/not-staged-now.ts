import { CliError } from '../errors.ts'
import type { RemoteError } from '../remote/client.ts'

const CODES = new Set(['server-behind', 'editing-paused'])

/** Story 860: the code of a staging the site may not take now, for `details`. */
export const codeDetails = ({ problem }: RemoteError): { code: string } | undefined =>
  CODES.has(problem.code) ? { code: problem.code } : undefined

/** A 503 as an error to try again, saying which it is; undefined for any other answer. */
export function notStagedNow(error: RemoteError): CliError | undefined {
  if (error.problem.status !== 503) return undefined
  return new CliError('unavailable', error.message, { details: codeDetails(error) })
}
