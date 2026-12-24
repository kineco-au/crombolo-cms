import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { refuseTimesThere } from '../../support/in-workspace.ts'
import { libraryInWorkspace, needSection, refersToLibrary } from '../../support/library.ts'
import { publishElement } from '../../support/library-content.ts'
import {
  dryRunAtOnce,
  publishedField,
  refuseLibraryToMain,
  toMainFlags,
  withPublishAtOnce,
} from '../../support/merge-at-once.ts'
import {
  FOR_APPROVAL_RETIRED,
  publishArgs,
  publishFlags,
  publishPages,
  publishRequest,
  publishSpec,
  refuseHostedPublish,
} from '../../support/publish.ts'

export default class ContentUnpublish extends BaseCommand {
  static override summary = 'take a page down; --descendants for the branch below it'
  static override description = [
    '--culture per culture; --at and --until schedule it instead.',
    '--workspace does it in a workspace, opened if there is none, and takes no --at or --until: `workspace publish --at` schedules the whole of it; a page a workflow covers is changed only there, and the workspace is sent for approval with `crombolo workspace send`. `content bring-back` undoes it there; a page made there is deleted instead.',
    'A Library element, named `library:/…`, is unpublished now. A menu reaches templates and the Delivery API only once it is published.',
    '--to-main, where Main takes changes only from a workspace, takes it down in a workspace named after the page and publishes that at once; refused, writing nothing, where a workflow covers it or you may not publish it.',
  ].join('\n\n')
  static override examples = ['<%= config.bin %> content unpublish "/Home/Visit us"']
  static override args = publishArgs
  static override flags = {
    ...publishFlags,
    ...toMainFlags,
    'dry-run': Flags.boolean({
      summary: 'say what it would do, changing nothing',
      exclusive: ['workspace'],
    }),
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    ...publishSpec,
    outputFields: [...publishSpec.outputFields, publishedField],
  }

  async run() {
    const { args, flags } = await this.parse(ContentUnpublish)
    if (flags['for-approval']) this.fail('usage', FOR_APPROVAL_RETIRED)
    refuseHostedPublish(flags)
    refuseTimesThere(flags)
    if (await refersToLibrary(args.page)) {
      refuseLibraryToMain(flags['to-main'])
      libraryInWorkspace(flags.workspace)
      return publishElement(this, false, args.page, flags)
    }
    needSection(false)
    if (flags['dry-run'])
      return dryRunAtOnce(this, flags, () => publishRequest(false, args.page, flags), 'take down')
    return withPublishAtOnce(
      this,
      flags,
      (io, workspace) => publishPages(io, false, args.page, { ...flags, workspace }),
      () => publishRequest(false, args.page, flags),
    )
  }
}
