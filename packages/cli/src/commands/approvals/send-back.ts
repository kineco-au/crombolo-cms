import { BaseCommand } from '../../base.ts'
import {
  approvalSiteFlags,
  approvalSubjectArg,
  decide,
  decisionFields,
  onApprovals,
  workspaceDecisionFlags,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** Sends a workspace back from approval (stories 240, 676). */
export default class ApprovalsSendBack extends BaseCommand {
  static override summary = 'send a workspace back from approval to whoever sent it'
  static override description =
    'As the Inbox does: from a stage you can decide. A workflow may ask why, with --note. A workspace sent back by any workflow goes back whole, and opens again to change.'
  static override examples = [
    '<%= config.bin %> approvals send-back "Spring sale" --note "The banner is wrong"',
  ]
  static override args = { workspace: approvalSubjectArg }
  static override flags = {
    ...approvalSiteFlags,
    ...workspaceDecisionFlags,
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
    const { args, flags } = await this.parse(ApprovalsSendBack)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, (site) =>
      decide(this, site, args.workspace, 'send-back', flags),
    )
  }
}
