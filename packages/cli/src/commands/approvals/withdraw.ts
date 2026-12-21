import { BaseCommand } from '../../base.ts'
import {
  approvalSiteFlags,
  approvalSubjectArg,
  decide,
  decisionFields,
  onApprovals,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** Withdraws a workspace's request for approval (stories 240, 676). */
export default class ApprovalsWithdraw extends BaseCommand {
  static override summary = "withdraw a workspace's request for approval"
  static override description =
    'The person who sent it takes it back, and the workspace opens again as it was; a command-line token only one its person sent. The workspace is named by its name or key.'
  static override examples = ['<%= config.bin %> approvals withdraw "Spring sale"']
  static override args = { workspace: approvalSubjectArg }
  static override flags = {
    ...approvalSiteFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...decisionFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApprovalsWithdraw)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, (site) => decide(this, site, args.workspace, 'withdraw', {}))
  }
}
