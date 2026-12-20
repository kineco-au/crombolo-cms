import { BaseCommand } from '../../base.ts'
import {
  approvalSiteFlags,
  approvalSubjectArg,
  decide,
  decisionFields,
  onApprovals,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** Withdraws a request for approval (story 240): a workspace's, or a page's from before (story 676). */
export default class ApprovalsWithdraw extends BaseCommand {
  static override summary = "withdraw a workspace's request for approval, or a page's"
  static override description =
    'The person who sent it takes it back, and the workspace opens again as it was; a command-line token only one its person sent. A workspace is named by its name or key; a page, by its path or uuid, has a request only from before workspaces were sent for approval, which its sender or an administrator withdraws.'
  static override examples = [
    '<%= config.bin %> approvals withdraw "Spring sale"',
    '<%= config.bin %> approvals withdraw /news/spring-sale',
  ]
  static override args = { page: approvalSubjectArg }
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
    return onApprovals(this, flags, (site) => decide(this, site, args.page, 'withdraw', {}))
  }
}
