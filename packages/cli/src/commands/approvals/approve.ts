import { Flags } from '@oclif/core'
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

/** Approves a page waiting for approval (story 240). */
export default class ApprovalsApprove extends BaseCommand {
  static override summary = "approve a page's request or a workspace's, at a stage you can approve"
  static override description =
    'As the Approvals section does: only for a stage whose groups you are in, never your own request where the workflow refuses that, and with a comment where the workflow asks for one. --stage chooses among several you can approve. A workspace sent for approval is named by its name: --workflow chooses among the workflows you may decide it in, and the last approval merges it.'
  static override examples = [
    '<%= config.bin %> approvals approve /news/spring-sale',
    '<%= config.bin %> approvals approve /news/spring-sale --comment "Looks right"',
    '<%= config.bin %> approvals approve "Spring sale" --workflow "Legal review"',
  ]
  static override args = { page: approvalSubjectArg }
  static override flags = {
    ...approvalSiteFlags,
    stage: Flags.string({
      summary: 'the stage, where you can decide several',
      helpValue: '<alias>',
    }),
    comment: Flags.string({ summary: 'what you say with it', helpValue: '<text>' }),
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
    const { args, flags } = await this.parse(ApprovalsApprove)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, (site) => decide(this, site, args.page, 'approve', flags))
  }
}
