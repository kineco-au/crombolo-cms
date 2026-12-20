import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { approvalSiteFlags, onApprovals } from '../../support/approvals.ts'
import { choicesOf } from '../../support/merge-choices.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  requestCall,
  requestInFullFields,
  requestInFullLines,
  type ShownRequestInFull,
} from '../../support/workspace-requests.ts'

/** Story 696: an extension's choice for the merge of a workspace waiting for approval, changed. */
export default class ApprovalsChoose extends BaseCommand {
  static override summary = "change an extension's choice for a waiting workspace's merge"
  static override description =
    'Its sender, or an approver at its stage now, changes a choice an extension asks at the merge, until the last approval merges it. The request shows who changed it last, and the audit log records each change. A choice left out keeps its answer.'
  static override examples = [
    '<%= config.bin %> approvals choose "Spring campaign" --choice releases.release=wait',
  ]
  static override args = {
    workspace: Args.string({
      required: true,
      description: 'the workspace sent for approval, by its name or key',
    }),
  }
  static override flags = {
    ...approvalSiteFlags,
    choice: Flags.string({
      summary: "an extension's choice for the merge, as <choice>=<option>; repeatable",
      multiple: true,
      required: true,
      helpValue: '<choice>=<option>',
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
    const { args, flags } = await this.parse(ApprovalsChoose)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    const choices = choicesOf(flags.choice)
    return onApprovals(this, flags, async (site) => {
      if (!site.offers('merge-choices'))
        throw new CliError('refused', 'This site needs a newer crombolo to change a choice.')
      await requestCall(
        site,
        'POST',
        `approvals/workspaces/${encodeURIComponent(args.workspace)}/choose`,
        { choices },
      )
      const shown = await requestCall<ShownRequestInFull>(
        site,
        'GET',
        `approvals/workspaces/${encodeURIComponent(args.workspace)}`,
      )
      for (const line of requestInFullLines(shown)) this.say(line)
      return shown
    })
  }
}
