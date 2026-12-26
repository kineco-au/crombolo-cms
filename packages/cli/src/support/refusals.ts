/**
 * A refusal of the code a site's folder and a hosted site share, as the command line gives it:
 * the same sentence, hint and exit code whichever refused.
 */
import { CommandRefusal, refusalIn } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'

/** Story 669: a covered page's refusal, naming the flag that makes the change in a workspace. */
export const COVERED_HINT =
  'Add --workspace <name> to make the change in a workspace, opened if there is none.'

/** The words a refusal is given in: a covered page's with `--workspace` named. */
export const refusalWords = (result: { kind: string; reason: string }): string =>
  result.kind === 'covered' ? `${result.reason} ${COVERED_HINT}` : result.reason

export const cliRefusal = ({ kind, message, hint }: CommandRefusal): CliError =>
  new CliError(
    kind === 'covered' ? 'refused' : kind,
    refusalWords({ kind, reason: message }),
    hint ? { hint } : {},
  )

/** The error as the command line's, where it is a refusal of the shared code. */
export const asCliError = (error: unknown): unknown =>
  error instanceof CommandRefusal ? cliRefusal(error) : error

/** What a hosted site refused, as the command says it in the site's own folder. */
export async function hostedRefusal(response: Response): Promise<Error> {
  const problem: unknown = await response
    .clone()
    .json()
    .catch(() => undefined)
  const refusal = refusalIn(problem)
  return refusal ? cliRefusal(refusal) : problemOf(response)
}
