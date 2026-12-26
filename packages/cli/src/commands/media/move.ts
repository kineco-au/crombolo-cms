import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { itemsArg, placeField, positionals, sayMoved, selectionFields } from '../../support/tree.ts'

export default class MediaMove extends BaseCommand {
  static override summary = 'move media items, and what is inside them, into another folder'
  static override description = [
    'Every item named is checked before any moves: one that cannot go there stops them all. `--to /` moves them to the top level.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media move /Images/Logo.png --to /Brand',
    '<%= config.bin %> media move /Uploads/a.jpg /Uploads/b.jpg --to /Gallery --dry-run',
  ]
  static override strict = false
  static override usage = 'media move ITEM... --to <path|uuid|/>'
  static override args = { item: itemsArg('media') }
  static override flags = {
    accept: acceptFlag,
    to: Flags.string({
      required: true,
      summary: 'the folder to move them into; / for the top level',
      helpValue: '<path|uuid|/>',
    }),
    'dry-run': dryRun,
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [...selectionFields, placeField],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { argv, flags } = await this.parse(MediaMove)
    const input = { refs: positionals(argv), to: flags.to, dryRun: flags['dry-run'] }
    const site = await contentSite(this, flags)
    return sayMoved(this, 'media', input.dryRun, site.moveMedia(input))
  }
}
