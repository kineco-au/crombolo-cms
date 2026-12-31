/**
 * What `content publish` and `unpublish` take and say (story 1120); the work is done by
 * `@crombolo/server/content-commands`.
 */

import type { Published } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import type { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { acceptFlag } from './accept.ts'
import type { AskedFlags } from './asked.ts'
import { contentSite } from './content-site.ts'
import { many } from './flags.ts'
import { APPROVAL_GONE, goneFlags } from './gone-flags.ts'
import { changeFlags, heldIn, workspaceField } from './in-workspace.ts'
import { saying } from './refusals.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'

export const publishArgs = {
  page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
}

export const publishFlags = {
  accept: acceptFlag,
  descendants: Flags.boolean({ summary: 'the branch below it too' }),
  culture: many('only this culture; repeatable', '<iso>'),
  'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  ...changeFlags,
  ...goneFlags('to-main', 'at', 'until', ...APPROVAL_GONE),
  // Story 669: retired; answered with what to use instead.
  'for-approval': Flags.boolean({
    summary: 'retired: make the change with --workspace, then `crombolo workspace send` it',
    hidden: true,
  }),
  ...profileFlags,
}

export const publishSpec = {
  effects: 'idempotent',
  cardinality: 'bounded',
  outputFields: [
    {
      name: 'pages',
      type: 'array',
      items: {
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'changed', type: 'boolean' },
          {
            name: 'standing',
            type: 'string',
            optional: true,
            description:
              'why publishing changed nothing: live, or made in the workspace, so live once that is published',
          },
        ],
      },
    },
    { name: 'cultures', type: 'array', items: { type: 'string' } },
    { name: 'changed', type: 'boolean' },
    workspaceField,
  ],
  errors: ['not_found', 'refused', 'usage'],
} as const

/** Story 669: what `--for-approval` answers now. */
const FOR_APPROVAL_RETIRED =
  '--for-approval is retired: make the change with --workspace <name>, then send it with `crombolo workspace send <name>`.'

/** What came of each page or Library item, for a person. */
function sayDone(io: Io, publishing: boolean, dryRun: boolean, done: Published): void {
  const did = publishing
    ? dryRun
      ? 'would bring back'
      : 'brought back'
    : dryRun
      ? 'would take down'
      : 'taken down'
  const named = (page: { name: string }) => (done.library ? done.path : page.name)
  const inLanguages = done.cultures.length > 0 ? ` in ${done.cultures.join(', ')}` : ''
  for (const page of done.pages)
    if (page.changed) io.say(`  ${did}  ${named(page)}${inLanguages}`)
    else if (page.standing === 'made')
      io.say(`  made there: ${named(page)} goes live with the workspace`)
    else io.say(`  already ${publishing ? 'live' : 'down'}: ${named(page)}`)
  if (dryRun) io.say('\nNothing was changed (--dry-run).')
  else if (done.workspace !== null && done.pages.some((p) => p.changed || p.standing === 'made'))
    io.say(heldIn({ name: done.workspace }))
}

interface PublishFlags extends AskedFlags {
  descendants: boolean
  culture: string[]
  'for-approval'?: boolean
  'dry-run': boolean
  profile?: string
  env?: string
}

/** `content publish` and `content unpublish`: live, or down, once the workspace is published. */
export async function publishAsked(
  command: BaseCommand,
  publishing: boolean,
  ref: string,
  flags: PublishFlags,
) {
  if (flags['for-approval']) throw new CliError('usage', FOR_APPROVAL_RETIRED)
  const site = await contentSite(command, flags)
  const dryRun = flags['dry-run']
  // A site from before 0.118.0 publishes nothing in a workspace, but brings a page back there.
  if (publishing) site.hosted?.needs('workspace-new')
  const { pages, cultures, workspace } = await saying(
    site.publishContent({
      ref,
      publishing,
      descendants: flags.descendants,
      cultures: flags.culture,
      dryRun,
    }),
    (done) => sayDone(command, publishing, dryRun, done),
  )
  return { pages, cultures, workspace, changed: !dryRun && pages.some((page) => page.changed) }
}
