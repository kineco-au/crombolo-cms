import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { approvalSiteFlags, onApprovals } from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  requestCall,
  requestInFullFields,
  requestInFullLines,
  type ShownRequestInFull,
} from '../../support/workspace-requests.ts'

/** Story 666: one item of a workspace waiting for approval, accepted or rejected. */
export default class ApprovalsMark extends BaseCommand {
  static override summary = 'accept or reject one item of a workspace waiting for approval'
  static override description =
    "At the stage you decide in the workflow covering the item: the mark is the stage's, seen by everyone who decides it, the latest standing. What the workspace takes away is accepted or rejected the same way, named by its id or title, at any stage you decide. Any rejection at a stage refuses its approval, so the workspace is sent back. --note says why an item is rejected, the first comment of its thread, which `workspace comments` lists and `workspace comment` answers; --workflow chooses where you decide the item in several."
  static override examples = [
    '<%= config.bin %> approvals mark "Spring campaign" "Summer opening hours" --accept',
    '<%= config.bin %> approvals mark "Spring campaign" property-retired:article.subtitle --accept',
    '<%= config.bin %> approvals mark "Spring campaign" "Our story" --reject --note "The opening year is 1987."',
  ]
  static override args = {
    workspace: Args.string({
      required: true,
      description: 'the workspace sent for approval, by its name or key',
    }),
    item: Args.string({
      required: true,
      description: 'the item, by its name or key, or something to accept, by its id or title',
    }),
  }
  static override flags = {
    ...approvalSiteFlags,
    accept: Flags.boolean({ summary: 'accept it', exactlyOne: ['accept', 'reject'] }),
    reject: Flags.boolean({ summary: 'reject it', exactlyOne: ['accept', 'reject'] }),
    note: Flags.string({
      summary: 'why it is rejected',
      helpValue: '<text>',
      dependsOn: ['reject'],
    }),
    workflow: Flags.string({
      summary: 'the workflow you decide the item in, where you decide it in several',
      helpValue: '<name>',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...requestInFullFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApprovalsMark)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, async (site) => {
      if (!site.offers('workspace-marks'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to mark a workspace request.',
        )
      const shown = await requestCall<ShownRequestInFull>(
        site,
        'POST',
        `approvals/workspaces/${encodeURIComponent(args.workspace)}/mark`,
        {
          item: args.item,
          mark: flags.accept ? 'accepted' : 'rejected',
          ...(flags.note ? { note: flags.note } : {}),
          ...(flags.workflow ? { workflow: flags.workflow } : {}),
        },
      )
      for (const line of requestInFullLines(shown)) this.say(line)
      return shown
    })
  }
}
