import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { approvalSiteFlags, onApprovals } from '../../support/approvals.ts'
import { withPages } from '../../support/losses.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  requestCall,
  requestInFullFields,
  requestInFullLines,
  type ShownRequestInFull,
} from '../../support/workspace-requests.ts'

/** Story 666: a workspace waiting for approval, as the Inbox shows it. */
export default class ApprovalsShow extends BaseCommand {
  static override summary = 'a workspace waiting for approval, with each item and its mark'
  static override description =
    'Who sent it, when and their note; what it takes away, with the pages that lose it and who accepted it; each covering workflow with its stage and state, and the changes it covers, each with what happens to it and its mark at a stage you decide; then what no workflow covers. The workspace is named by its name or key; you need not be in it to decide it.'
  static override examples = [
    '<%= config.bin %> approvals show "Spring campaign"',
    '<%= config.bin %> approvals show "Spring campaign" -o json',
  ]
  static override args = {
    workspace: Args.string({
      required: true,
      description: 'the workspace sent for approval, by its name or key',
    }),
  }
  static override flags = { ...approvalSiteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [whereField, ...requestInFullFields],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApprovalsShow)
    return onApprovals(this, flags, async (site) => {
      if (!site.offers('workspace-marks'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to show a workspace request.',
        )
      const shown = await requestCall<ShownRequestInFull>(
        site,
        'GET',
        `approvals/workspaces/${encodeURIComponent(args.workspace)}`,
      )
      const toAccept = await withPages(
        site,
        `approvals/workspaces/${encodeURIComponent(args.workspace)}`,
        shown.toAccept ?? [],
      )
      for (const line of requestInFullLines({ ...shown, toAccept })) this.say(line)
      return shown.toAccept ? { ...shown, toAccept } : shown
    })
  }
}
