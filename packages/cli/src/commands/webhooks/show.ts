import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { eventNameOf } from '../../support/names.ts'
import { webhookFlags, webhookLabel, withWebhooks } from '../../support/webhooks.ts'

/** One of a running site's webhooks (stories 251, 708); a typed-in secret is never shown. */
export default class WebhooksShow extends BaseCommand {
  static override summary = 'one webhook: where it is sent, on what, and the headers it sends'
  static override examples = [
    '<%= config.bin %> webhooks show "Search index"',
    '<%= config.bin %> webhooks show "Search index" --profile production',
  ]
  static override args = {
    webhook: Args.string({ required: true, description: 'the webhook, by its name or key' }),
  }
  static override flags = { ...webhookFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = { effects: 'read_only', cardinality: 'single', stdoutSchema: {} } as const

  async run() {
    const { args, flags } = await this.parse(WebhooksShow)
    return withWebhooks(flags, async (site) => {
      const webhook = await site.find(args.webhook)
      this.say(`  ${site.where}`)
      this.say(
        `Webhook "${webhookLabel(webhook)}" (${webhook.key})${webhook.enabled ? '' : ', turned off'}`,
      )
      if (webhook.description) this.say(`  ${webhook.description}`)
      this.say(`  sent to        ${webhook.url}`)
      this.say(`  on             ${webhook.events.map(eventNameOf).join(', ')}`)
      this.say(`  content types  ${webhook.contentTypes.join(', ') || 'every one'}`)
      if (webhook.workflows.length > 0) this.say(`  workflows      ${webhook.workflows.join(', ')}`)
      if (webhook.payload === 'crombolo') this.say("  sends          crombolo's payload")
      for (const [name, value] of Object.entries(webhook.headers))
        this.say(`  header         ${name}: ${value}`)
      return { where: site.where, ...webhook }
    })
  }
}
