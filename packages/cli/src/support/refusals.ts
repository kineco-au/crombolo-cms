/**
 * A refusal of the code a site's folder and a hosted site share, as the command line gives it:
 * the same sentence, hint and exit code whichever refused.
 */
import { CommandRefusal, refusalIn } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import { SCHEDULED_CHANGE, SCHEDULED_HINT } from './accept.ts'
import { approvalHint } from './acting.ts'

/** Story 669: a covered page's refusal, naming the flag that makes the change in a workspace. */
export const COVERED_HINT =
  'Add --workspace <name> to make the change in a workspace, with --new where there is none of that name.'

/** The words a refusal is given in: with `--workspace` named, where a workspace takes the change. */
export const refusalWords = (result: {
  kind: string
  reason: string
  covered?: { mainOnly?: boolean }
}): string =>
  result.kind === 'covered' && !result.covered?.mainOnly
    ? `${result.reason} ${COVERED_HINT}`
    : result.reason

export const cliRefusal = ({ kind, message, hint, details }: CommandRefusal): CliError =>
  new CliError(
    kind === 'covered' || kind === 'approval' ? 'refused' : kind,
    kind === 'approval' ? approvalHint(message) : refusalWords({ kind, reason: message }),
    { ...(hint ? { hint } : {}), ...(details ? { details } : {}) },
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
  if (refusal) return cliRefusal(refusal)
  const error = await problemOf(response)
  const { code, detail, scheduled } = error.problem
  return code === SCHEDULED_CHANGE && detail
    ? new CliError('refused', `${detail}.`, { hint: SCHEDULED_HINT, details: scheduled })
    : error
}

/**
 * Runs an operation, then `say` says what it did. One refused part-way tells `before` what was
 * done first.
 */
export async function saying<T>(
  work: Promise<T>,
  say: (done: T) => void,
  before?: (done: T) => void,
): Promise<T> {
  let done: T
  try {
    done = await work
  } catch (error) {
    if (error instanceof CommandRefusal && error.done !== undefined) before?.(error.done as T)
    throw error
  }
  say(done)
  return done
}
