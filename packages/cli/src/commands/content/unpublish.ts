import { BaseCommand } from '../../base.ts'
import { refuseLibraryInWorkspace } from '../../support/in-workspace.ts'
import { needSection, refersToLibrary } from '../../support/library.ts'
import { publishElement } from '../../support/library-content.ts'
import {
  FOR_APPROVAL_RETIRED,
  publishArgs,
  publishFlags,
  publishPages,
  publishSpec,
  refuseHostedPublish,
} from '../../support/publish.ts'

export default class ContentUnpublish extends BaseCommand {
  static override summary = 'take a page down; --descendants for the branch below it'
  static override description = [
    '--culture per culture; --at and --until schedule it instead.',
    '--workspace does it in a workspace, opened if there is none; a page a workflow covers is changed only there, and the workspace is sent for approval with `crombolo workspace send`.',
    'A Library element, named `library:/…`, is unpublished now. A menu reaches templates and the Delivery API only once it is published.',
  ].join('\n\n')
  static override args = publishArgs
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = publishSpec

  async run() {
    const { args, flags } = await this.parse(ContentUnpublish)
    if (flags['for-approval']) this.fail('usage', FOR_APPROVAL_RETIRED)
    refuseHostedPublish(flags)
    if (await refersToLibrary(args.page)) {
      refuseLibraryInWorkspace(flags.workspace)
      return publishElement(this, false, args.page, flags)
    }
    needSection(false)
    return publishPages(this, false, args.page, flags)
  }
}
