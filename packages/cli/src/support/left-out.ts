/**
 * Story 669: what a bundle install or site import leaves out because a workflow covers it,
 * and `--skip-workflows`, an administrator's choice to write it to Main without approval.
 */

import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'
import type { Io } from './site.ts'

export const skipWorkflowsFlag = Flags.boolean({
  summary: 'write what a workflow covers to Main too, without approval; administrators only',
})

export const leftOutField = {
  name: 'leftOut',
  type: 'array',
  items: {
    type: 'object',
    fields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'workflow', type: 'string' },
    ],
  },
} as const

/** A page, media or Library item or file a workflow covers, as the install names it. */
export interface LeftOut {
  key: string
  name: string
  workflow: string
}

/** Refuses `--skip-workflows` to someone signed in who is not an administrator. */
export function maySkipWorkflows(skip: boolean | undefined): void {
  const person = signedInPerson()
  if (skip && person && !person.isAdmin)
    throw new CliError('refused', 'Only an administrator can skip the workflows.', {
      hint: 'Leave out --skip-workflows: what a workflow covers is left out.',
    })
}

/** Each item a workflow covers on a line, then what happened to them. */
export function sayLeftOut(io: Io, pages: readonly LeftOut[], skipped: boolean): void {
  if (pages.length === 0) return
  io.say('  Workflows cover these')
  for (const page of pages) io.say(`    ${page.name}  ${page.workflow}`)
  io.say(skipped ? '  They are written to Main without approval.' : '  They are left out.')
}
