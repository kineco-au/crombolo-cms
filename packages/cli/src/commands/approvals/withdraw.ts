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

/** Withdraws a request for approval (story 240). */
export default class ApprovalsWithdraw extends BaseCommand {
  static override summary = 'withdraw a request for approval'
  static override description =
    'The person who sent it, or an administrator, takes it back; a command-line token only one its person sent.'
  static override examples = ['<%= config.bin %> approvals withdraw /news/spring-sale']
  static override args = { page: approvalPageArg }
  static override flags = {
    ...approvalSiteFlags,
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
    const { args, flags } = await this.parse(ApprovalsWithdraw)
    // The site's own routes audit it, as the back office's actions are.
    this.auditedElsewhere = true
    return onApprovals(this, flags, async (site) => {
      const done = await site.json<ShownRequest>('POST', pageRoute(args.page, 'withdraw'), {})
      this.say(requestLine(done))
      return done
    })
  }
}
