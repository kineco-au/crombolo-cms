/** `--accept scheduled` on the commands that write to Main (story 789). */
import { Flags } from '@oclif/core'

const SCHEDULED = 'scheduled'

export const acceptFlag = Flags.string({
  summary: 'scheduled: go ahead with a change in the way of a scheduled workspace',
  options: [SCHEDULED],
  helpValue: SCHEDULED,
})

let accepted = false

/** Reads the flag before the command does: what it writes and what it sends both ask. */
export function readAccept(argv: readonly string[]): boolean {
  const end = argv.indexOf('--')
  const flags = end < 0 ? argv : argv.slice(0, end)
  accepted = flags.some(
    (arg, i) =>
      arg === `--accept=${SCHEDULED}` || (arg === '--accept' && flags[i + 1] === SCHEDULED),
  )
  return accepted
}

/** What a request to a hosted site says with it. */
export const acceptHeaders = (): Record<string, string> =>
  accepted ? { 'crombolo-accept': SCHEDULED } : {}

/** What a refusal's problem is called, and what a person does about it. */
export const SCHEDULED_CHANGE = 'ScheduledChange'
export const SCHEDULED_HINT = 'Add --accept scheduled to go ahead.'
