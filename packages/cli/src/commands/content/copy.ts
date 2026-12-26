import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { workspaceField, workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { placeField, sayCopied } from '../../support/tree.ts'

export default class ContentCopy extends BaseCommand {
  static override summary = 'copy a page under another page; --descendants for the branch below it'
  static override description = [
    'The copy is a draft with a free name among its new siblings, as a copy in the backoffice is. `--to /` copies it to the top level.',
    'A Library element, named `library:/…`, is copied into a Library folder: `--to library:/` is the top of the Library.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content copy /Campaigns/Spring --to /Campaigns --descendants',
    '<%= config.bin %> content copy library:/Menus/Main --to library:/Archive',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description: 'the page: a path or a uuid; library:/… for a Library element',
    }),
  }
  static override flags = {
    accept: acceptFlag,
    to: Flags.string({
      required: true,
      summary: 'the page to copy it under; / for the top level',
      helpValue: '<path|uuid|/>',
    }),
    descendants: Flags.boolean({ summary: 'the pages below it too' }),
    'dry-run': dryRun,
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string', nullable: true, description: 'the copy; null in a dry run' },
      { name: 'name', type: 'string' },
      placeField,
      { name: 'changed', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentCopy)
    const { to, descendants } = flags
    const site = await contentSite(this, flags)
    return sayCopied(
      this,
      flags,
      site.copyContent({
        ref: args.page,
        to,
        descendants,
        dryRun: flags['dry-run'],
      }),
    )
  }
}
