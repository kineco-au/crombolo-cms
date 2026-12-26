/** What the `content block` commands take and say (story 253). */

import { nameTakenWords } from '@crombolo/data'
import type { BlocksChanged } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { acceptFlag } from './accept.ts'
import { workspaceField } from './in-workspace.ts'
import { pageFlags, saySaved } from './pages.ts'
import type { Io } from './site.ts'

/** What was done to a page's blocks, or would be; answers what the command gives as JSON. */
export function sayBlocks(
  io: Io,
  done: BlocksChanged,
  property: string,
  said: string,
  published: boolean,
) {
  const { key, path, changed, workspace } = done
  const line = `${path}  ${property}: ${said}`
  if (changed) {
    io.say(`  changed  ${line}`)
    for (const taken of done.named) io.say(`  ${nameTakenWords(taken)}`)
    saySaved(io, workspace === null ? undefined : { name: workspace }, published)
  } else {
    io.say(`  would change  ${line}`)
    io.say('\nNothing was changed (--dry-run).')
  }
  return { key, path, changed, workspace }
}

/** The blocks a command names, and how it saves them. */
export const blocksOf = (
  args: { page: string; property: string },
  flags: { culture?: string; publish?: boolean; 'dry-run'?: boolean },
) => ({
  page: args.page,
  property: args.property,
  ...(flags.culture !== undefined ? { culture: flags.culture } : {}),
  publish: flags.publish === true,
  dryRun: flags['dry-run'] === true,
})

export const placeFlags = {
  before: Flags.string({ summary: 'put it before this block', helpValue: '<alias|key>' }),
  after: Flags.string({ summary: 'put it after this block', helpValue: '<alias|key>' }),
  first: Flags.boolean({ summary: 'put it first' }),
  last: Flags.boolean({ summary: 'put it last' }),
}

/** The flags every block command takes. */
export const blockFlags = {
  accept: acceptFlag,
  culture: pageFlags.culture,
  publish: pageFlags.publish,
  'skip-approval': pageFlags['skip-approval'],
  'without-approval': pageFlags['without-approval'],
  reason: pageFlags.reason,
  'dry-run': pageFlags['dry-run'],
  workspace: pageFlags.workspace,
}

export const blockArgs = {
  page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  property: Args.string({ required: true, description: 'its block list or grid property' }),
}

export const blockSpec = {
  effects: 'idempotent',
  cardinality: 'single',
  outputFields: [
    { name: 'key', type: 'string' },
    { name: 'path', type: 'string' },
    { name: 'changed', type: 'boolean' },
    workspaceField,
  ],
  errors: ['not_found', 'usage', 'refused'],
} as const
