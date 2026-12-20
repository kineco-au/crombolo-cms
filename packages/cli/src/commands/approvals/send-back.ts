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

/** Sends a workspace back from approval, or a page from before (stories 240, 676). */
export default class ApprovalsSendBack extends BaseCommand {
  static override summary =
    'send a workspace back from approval, or a page from before, to an earlier stage or whoever sent it'
  static override description =
    'As the Approvals section does: from a stage you can decide, to the stage the workflow names, or to the person who sent it. A workflow may ask why. A workspace sent back by any workflow goes back whole, and opens again to change. A page has a request only from before workspaces were sent for approval.'
  static override examples = [
    '<%= config.bin %> approvals send-back "Spring sale" --note "The banner is wrong"',
    '<%= config.bin %> approvals send-back /news/spring-sale --comment "The price is wrong"',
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
    const { args, flags } = await this.parse(ApprovalsSendBack)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, (site) => decide(this, site, args.page, 'send-back', flags))
  }
}
