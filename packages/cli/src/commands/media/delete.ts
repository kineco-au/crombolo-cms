import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { itemsArg, positionals, sayDeleted, selectionFields } from '../../support/tree.ts'

export default class MediaDelete extends BaseCommand {
  static override summary = 'move media items, and what is inside them, to the recycle bin'
  static override description = [
    'Every item named is checked before any moves: one that cannot be deleted stops them all. An item already in the recycle bin is left there.',
    'To delete for good, files and all, empty the recycle bin: `crombolo recycle-bin empty --media`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media delete /Uploads/old-logo.png',
    '<%= config.bin %> media delete /Uploads/a.jpg /Uploads/b.jpg --dry-run',
  ]
  static override strict = false
  static override usage = 'media delete ITEM...'
  static override args = { item: itemsArg('media') }
  static override flags = {
    accept: acceptFlag,
    'dry-run': dryRun,
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: selectionFields,
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { argv, flags } = await this.parse(MediaDelete)
    const input = { refs: positionals(argv), dryRun: flags['dry-run'] }
    const site = await contentSite(this, flags)
    return sayDeleted(this, input.dryRun, site.deleteMedia(input))
  }
}
