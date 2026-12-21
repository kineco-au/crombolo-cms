import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import { webhookFlags, webhookLabel, withWebhooks } from '../../support/webhooks.ts'

/** A running site's webhook deleted (stories 251, 708): nothing more is sent for it. */
export default class WebhooksRemove extends BaseCommand {
  static override summary = 'delete a webhook from the running site'
  static override examples = [
    '<%= config.bin %> webhooks remove "Search index" --dry-run',
    '<%= config.bin %> webhooks remove "Search index" --profile production',
  ]
  static override args = {
    webhook: Args.string({ required: true, description: 'the webhook, by its name or key' }),
  }
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...webhookFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'webhook', type: 'string' },
      { name: 'key', type: 'string' },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WebhooksRemove)
    return withWebhooks(flags, async (site) => {
      const found = await site.find(args.webhook)
      const label = webhookLabel(found)
      this.say(`  ${site.where}`)
      this.say(`  The webhook "${label}" is deleted: nothing more is sent for it.`)
      if (flags['dry-run']) {
        this.say('\nNothing was changed (--dry-run).')
        return { where: site.where, webhook: label, key: found.key, changed: false }
      }
      await site.ask('DELETE', `/${found.key}`)
      return { where: site.where, webhook: label, key: found.key, changed: true }
    })
  }
}
