import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  approvalPageArg,
  approvalSiteFlags,
  onApprovals,
  pageRoute,
  requestFields,
  requestLine,
  type ShownRequest,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** Sends a page back from approval (story 240). */
export default class ApprovalsSendBack extends BaseCommand {
  static override summary = 'send a page back from approval, to an earlier stage or its editor'
  static override description =
    'As the Approvals section does: from a stage you can decide, to the stage the workflow names, or to the person who sent it. A workflow may ask why.'
  static override examples = [
    '<%= config.bin %> approvals send-back /news/spring-sale --comment "The price is wrong"',
  ]
  static override args = { page: approvalPageArg }
  static override flags = {
    ...approvalSiteFlags,
    stage: Flags.string({
      summary: 'the stage, where you can decide several',
      helpValue: '<alias>',
    }),
    comment: Flags.string({ summary: 'what you say with it', helpValue: '<text>' }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...requestFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApprovalsSendBack)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, async (site) => {
      const done = await site.json<ShownRequest>('POST', pageRoute(args.page, 'send-back'), {
        ...(flags.stage ? { stage: flags.stage } : {}),
        ...(flags.comment ? { comment: flags.comment } : {}),
      })
      this.say(requestLine(done))
      return done
    })
  }
}
