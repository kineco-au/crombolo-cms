import { BaseCommand } from '../../base.ts'
import { refuseLibraryInWorkspace } from '../../support/in-workspace.ts'
import { needSection, refersToLibrary } from '../../support/library.ts'
import { publishElement } from '../../support/library-content.ts'
import {
  publishArgs,
  publishFlags,
  publishPages,
  publishSpec,
  refuseHostedPublish,
  sendForApproval,
} from '../../support/publish.ts'

export default class ContentUnpublish extends BaseCommand {
  static override summary = 'take a page down; --descendants for the branch below it'
  static override description = [
    '--culture per culture; --at and --until schedule it instead. --for-approval sends it through its workflow, here or on a hosted site with --profile.',
    '--workspace does it in an open workspace, whose merge brings it to the site and asks any approval.',
    'A Library element, named `library:/…`, is unpublished now. A menu reaches templates and the Delivery API only once it is published.',
  ].join('\n\n')
  static override args = publishArgs
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = ['content', 'library'] as const
  static override spec = publishSpec

  async run() {
    const { args, flags } = await this.parse(ContentUnpublish)
    // Story 240: through the page's workflow, which the site's own routes audit.
    if (flags['for-approval']) {
      if (await refersToLibrary(args.page))
        this.fail('usage', '--for-approval is for pages; a Library element has no workflow.')
      this.auditedElsewhere = true
      return sendForApproval(this, false, args.page, flags)
    }
    refuseHostedPublish(flags)
    if (await refersToLibrary(args.page)) {
      refuseLibraryInWorkspace(flags.workspace)
      return publishElement(this, false, args.page, flags)
    }
    needSection(false)
    return publishPages(this, false, args.page, flags)
  }
}
