/** `--accept scheduled` on the commands that write to Main (story 789). */
import { Flags } from '@oclif/core'

const SCHEDULED = 'scheduled'

export const acceptFlag = Flags.string({
  summary: 'scheduled: go ahead with a change in the way of a scheduled workspace',
  options: [SCHEDULED],
  helpValue: SCHEDULED,
})

/** Story 842: `--accept <item>` beside `--accept scheduled`, where a command accepts what goes. */
export const acceptItemsFlag = Flags.string({
  summary:
    'something it takes away, by its id or kind, or scheduled: go ahead with a change in the way of a scheduled workspace; repeatable',
  multiple: true,
  helpValue: '<item>',
})

/** What is accepted of it, without `scheduled`. Pure. */
export const itemsAccepted = (accept: string | readonly string[] | undefined): string[] =>
  [accept ?? []].flat().filter((item) => item !== SCHEDULED)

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

/** The code of a site's refusal because its content is changed elsewhere (story 1277). */
export const LOCKED_CODE = 'content-locked'

/** What a refusal's problem is called, and what a person does about it. */
export const SCHEDULED_CHANGE = 'ScheduledChange'
export const SCHEDULED_HINT = 'Add --accept scheduled to go ahead.'
