/**
 * Story 724: a post on a workspace's site, run by the workspace whose page drew the form.
 * The words a refused or unanswered post says, and a workspace process's answer to one of
 * its actions as the action's own. docs/workspaces.md, "Posts to its actions".
 */
import { Outcome, type OutcomeStatus, ok, type RefusalStatus } from '@crombolo/core'
import type { ProcessAct } from './workspace-processes.ts'

/** A post whose field does not verify. */
export const ACTION_FORGED =
  'This form could not be checked. Load the page again and send it again.'

/** A post on a workspace's own address that its pages did not draw. */
export const ACTION_ELSEWHERE =
  'This form was not drawn by this site. Load the page again and send it again.'

/** A post of a form the site no longer has, or that is sent to another action. */
export const FORM_GONE = 'This form is no longer here.'

/** A post that is no post of a form sent to this action: none of the site's code was run for it. */
export class FormPostRefused extends Error {
  readonly outcome: Outcome<RefusalStatus>
  constructor(status: RefusalStatus, message: string) {
    super(message)
    this.outcome = Outcome.of(status, { message })
  }
}

/** A workspace none of whose actions could be loaded. */
export const ACTIONS_UNLOADED = 'its actions could not be loaded'

/** Why a workspace could not answer a post, naming it. */
export function cannotAnswer(workspace: string, why: string): string {
  if (why.startsWith(`The workspace "${workspace}"`)) return why
  const reason = why.replace(/\.$/, '')
  return `The workspace "${workspace}" could not answer: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.`
}

/**
 * What a workspace's process answered, as its action's answer: a `Response`, a `Result` or
 * a value. A process that could not answer is `fail`ed, naming the workspace; an action
 * that threw throws, as in Main.
 */
export async function actedAnswer(
  workspace: string,
  answer: ProcessAct,
  fail: (message: string) => Promise<Response>,
): Promise<unknown> {
  if (answer.type === 'rendered')
    return fail(cannotAnswer(workspace, answer.error ?? 'it stopped.'))
  if (answer.refused) throw new FormPostRefused(answer.refused.status, answer.refused.message)
  switch (answer.status) {
    case 'unloaded':
      return fail(cannotAnswer(workspace, ACTIONS_UNLOADED))
    case 'missing':
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
    case 'response': {
      const response = answer.response as NonNullable<typeof answer.response>
      return new Response(Buffer.from(response.body, 'base64'), {
        status: response.status,
        headers: response.headers,
      })
    }
    case 'outcome': {
      const outcome = answer.outcome as NonNullable<typeof answer.outcome>
      return Outcome.of(outcome.status as OutcomeStatus, {
        ...(outcome.message !== undefined ? { message: outcome.message } : {}),
        errors: outcome.errors ?? [],
        ...(outcome.location !== undefined ? { location: outcome.location } : {}),
      })
    }
    case 'ok':
      return ok(answer.value)
    case 'value':
      return answer.value
    default:
      throw new Error(`In the workspace "${workspace}": ${answer.error ?? 'the action failed.'}`)
  }
}
