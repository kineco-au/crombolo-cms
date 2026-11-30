import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  approvalSiteFlags,
  onApprovals,
  requestFields,
  requestLine,
  type ShownRequest,
} from '../../support/approvals.ts'
import { whereField } from '../../support/site-flags.ts'

/** The requests for approval on a site (story 240). */
export default class ApprovalsList extends BaseCommand {
  static override summary = 'the pages waiting for approval'
  static override description =
    'Every request still waiting or scheduled, oldest first: the page, its workflow and stage, who sent it and when. --waiting-for-me keeps those on a stage you can approve; --history lists the decided ones, newest first.'
  static override examples = [
    '<%= config.bin %> approvals list',
    '<%= config.bin %> approvals list --waiting-for-me',
    '<%= config.bin %> approvals list --history --profile riverside --env production',
  ]
  static override flags = {
    ...approvalSiteFlags,
    'waiting-for-me': Flags.boolean({
      summary: 'only requests on a stage you can approve',
      exclusive: ['history'],
    }),
    history: Flags.boolean({ summary: 'the decided requests, newest first' }),
    skip: Flags.integer({ summary: 'requests to pass over', default: 0, min: 0 }),
    take: Flags.integer({ summary: 'requests to list', default: 100, min: 1, max: 100 }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'total', type: 'integer' },
      { name: 'items', type: 'array', items: { type: 'object', fields: requestFields } },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(ApprovalsList)
    return onApprovals(this, flags, async (site) => {
      const query = new URLSearchParams({ skip: String(flags.skip), take: String(flags.take) })
      if (flags['waiting-for-me']) query.set('mine', 'true')
      if (flags.history) query.set('history', 'true')
      const found = await site.json<{ total: number; items: ShownRequest[] }>(
        'GET',
        `approvals?${query}`,
      )
      for (const request of found.items) this.say(requestLine(request))
      if (found.items.length === 0)
        this.say(
          flags.history
            ? '  No request has been decided yet.'
            : flags['waiting-for-me']
              ? '  Nothing is waiting for you.'
              : '  Nothing is waiting for approval.',
        )
      return { total: found.total, items: found.items }
    })
  }
}
