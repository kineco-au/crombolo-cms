import { libraryPath, ONLY_FOLDERS } from '@crombolo/server/content-commands'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { changeFlags, workspaceField } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { itemsArg, positionals, sayDeleted, selectionFields } from '../../support/tree.ts'
import { needsWorkspace, workspaceGiven, workspaceNamed } from '../../support/workspace-name.ts'

export default class ContentDelete extends BaseCommand {
  static override summary = 'move pages, and the pages below them, to the recycle bin'
  static override description = [
    'Every page named is checked before any moves: one that cannot be deleted stops them all. A page already in the recycle bin is left there.',
    'To delete for good, empty the recycle bin: `crombolo recycle-bin empty`.',
    'Library items, named `library:/…`, go to the Library’s recycle bin. A folder goes with what is in it, as one change and with no workspace named, unless something outside it uses an item in it.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content delete "/News/Old post"',
    '<%= config.bin %> content delete /Campaigns/Spring /Campaigns/Summer --dry-run',
    '<%= config.bin %> content delete library:/Menus/Old',
  ]
  static override strict = false
  static override usage = 'content delete PAGE...'
  static override args = { page: itemsArg('content') }
  static override flags = {
    accept: acceptFlag,
    'dry-run': dryRun,
    ...changeFlags,
    ...profileFlags,
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [...selectionFields, workspaceField],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { argv, flags } = await this.parse(ContentDelete)
    const input = { refs: positionals(argv), dryRun: flags['dry-run'] }
    const command = this.id ?? ''
    const inNone =
      workspaceGiven(flags).workspace === undefined &&
      input.refs.every((ref) => libraryPath(ref) !== undefined)
    if (!inNone) {
      const named = workspaceNamed(flags, { reading: false, command, argv: this.argv })
      this.workIn(named)
      flags.workspace = named.workspace
      const site = await contentSite(this, flags)
      return sayDeleted(this, input.dryRun, site.deleteContent(input))
    }
    const site = await contentSite(this, flags)
    if (site.hosted && !site.hosted.site.offers('library-folder-delete'))
      throw needsWorkspace(command, this.argv)
    try {
      return await sayDeleted(
        this,
        input.dryRun,
        site.deleteContent({ ...input, foldersOnly: true }),
      )
    } catch (error) {
      if (error instanceof Error && error.message === ONLY_FOLDERS)
        throw needsWorkspace(command, this.argv)
      throw error
    }
  }
}
