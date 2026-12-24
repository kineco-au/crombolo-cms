/**
 * `crombolo workflows off|on` (story 687): workflows turned off for the whole site, or one at
 * a time, each workspace waiting on them accepted or rejected first, through the site's own
 * routes, here or on a hosted site.
 */
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

export interface Waiting {
  key: string
  name: string
  state: 'waiting' | 'sent-back'
  sentBy: string
  alsoWaitingOn: string[]
}

export interface SwitchState {
  on: boolean
  toggle: boolean
  fixed: boolean | null
}

export interface TurnedOff extends SwitchState {
  published: string[]
  sentBack: string[]
  carriedOn: string[]
}

/** The route for the whole site, or one workflow. */
export const switchPath = (workflow?: string) =>
  workflow ? `workflows-switch/${encodeURIComponent(workflow)}` : 'workflows-switch'

/** Refused where the site cannot turn workflows off from here. */
export function needSwitch(site: WorkSite): void {
  if (!site.offers('workflows-switch'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to turn workflows off from the command line.',
      { hint: `${site.site} has to be upgraded first.` },
    )
}

/** Each workspace not named, refused before anything is asked of the site. */
export function refuseUndecided(
  waiting: readonly Waiting[],
  accept: readonly string[],
  reject: readonly string[],
): void {
  const named = (w: Waiting) =>
    [...accept, ...reject].some(
      (ref) =>
        ref.trim().toLowerCase() === w.name.toLowerCase() ||
        ref.trim().toLowerCase() === w.key.toLowerCase(),
    )
  const left = waiting.filter((w) => !named(w))
  if (left.length > 0)
    throw new CliError(
      'usage',
      `Accept or reject each workspace waiting for approval first: ${left.map((w) => `"${w.name}"`).join(', ')}.`,
      {
        hint: '--accept <workspace> publishes it without the approval; --reject <workspace> sends it back.',
        details: left.map((w) => `${w.name} (${w.state === 'waiting' ? 'waiting' : 'sent back'})`),
      },
    )
}

/** What turning off did, a line each. */
export function sayTurnedOff(io: Io, done: TurnedOff): void {
  for (const name of done.published) io.say(`  published  ${name}`)
  for (const name of done.sentBack) io.say(`  sent back  ${name}`)
  for (const name of done.carriedOn) io.say(`  carries on ${name}`)
}
