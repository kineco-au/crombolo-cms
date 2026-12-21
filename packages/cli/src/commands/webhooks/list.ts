import { BaseCommand } from '../../base.ts'
import { eventNameOf } from '../../support/names.ts'
import { whereField } from '../../support/site-flags.ts'
import { webhookFlags, webhookLabel, withWebhooks } from '../../support/webhooks.ts'

/** A running site's webhooks, the environment's own (stories 251, 708). */
export default class WebhooksList extends BaseCommand {
  static override summary = "the running site's webhooks"
  static override examples = [
    '<%= config.bin %> webhooks list',
    '<%= config.bin %> webhooks list --profile production',
  ]
  static override flags = { ...webhookFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string', nullable: true },
            { name: 'url', type: 'string' },
            { name: 'enabled', type: 'boolean' },
            { name: 'events', type: 'array', items: { type: 'string' } },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(WebhooksList)
    return withWebhooks(flags, async (site) => {
      const items = (await site.list()).map((w) => ({
        key: w.key,
        name: w.name,
        url: w.url,
        enabled: w.enabled,
        events: w.events,
      }))
      this.say(`  ${site.where}`)
      for (const item of items)
        this.say(
          `  ${webhookLabel(item).padEnd(24)} ${item.url.padEnd(40)} ${item.events.map(eventNameOf).join(', ')}${item.enabled ? '' : ' (off)'}`,
        )
      if (items.length === 0) this.say('No webhooks. `crombolo webhooks new` makes one.')
      return { where: site.where, items }
    })
  }
}
