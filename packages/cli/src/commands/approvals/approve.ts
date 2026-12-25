import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import {
  approvalSiteFlags,
  approvalSubjectArg,
  decide,
  decisionFields,
  onApprovals,
  workspaceDecisionFlags,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** Approves a workspace waiting for approval (stories 240, 676). */
export default class ApprovalsApprove extends BaseCommand {
  static override summary = "approve a workspace's request at a stage you can approve"
  static override description =
    'As the Inbox does: only for a stage whose groups you are in, never your own request where the workflow refuses that, and with a note where the workflow asks for one. The workspace is named by its name or key: --workflow chooses among the workflows you may decide it in, --stage among their stages, and the last approval publishes it, unless it is held: --hold leaves it approved, to be published with `workspace publish`.'
  static override examples = [
    '<%= config.bin %> approvals approve "Spring sale"',
    '<%= config.bin %> approvals approve "Spring sale" --hold',
    '<%= config.bin %> approvals approve "Spring sale" --workflow "Legal review" --note "Looks right"',
  ]
  static override args = { workspace: approvalSubjectArg }
  static override flags = {
    accept: acceptFlag,
    ...approvalSiteFlags,
    ...workspaceDecisionFlags,
    hold: Flags.boolean({ summary: 'hold it once approved, rather than publish it' }),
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
    const { args, flags } = await this.parse(ApprovalsApprove)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, (site) => decide(this, site, args.workspace, 'approve', flags))
  }
}
