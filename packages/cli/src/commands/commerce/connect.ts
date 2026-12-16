import { boundedCommerce } from '@crombolo/core'
import { COMMERCE_WEBHOOK_PATH } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 568: subscribes this environment's address to the shop's change notices. */
export default class CommerceConnect extends BaseCommand {
  static override summary = "subscribe this site to its shop's changes"
  static override description =
    'Tells the shop named in crombolo.config.ts to send its change notices to this site, so a price or stock change shows at once. The address is CROMBOLO_APPLICATION_URL unless --url names another.'
  static override flags = {
    url: Flags.string({
      summary: "the site's public address, when not CROMBOLO_APPLICATION_URL",
      helpValue: '<https://…>',
    }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'address', type: 'string' },
      { name: 'topics', type: 'array', items: { type: 'string' } },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(CommerceConnect)
    const config = await siteConfig()
    if (!config.commerce)
      this.fail(
        'refused',
        'This site names no shop.',
        'Name one as commerce in crombolo.config.ts.',
      )
    const base = (flags.url ?? config.applicationUrl ?? '').trim().replace(/\/+$/, '')
    if (!/^https?:\/\/[^/]/.test(base))
      this.fail(
        'usage',
        "The site's public address is not known.",
        'Set CROMBOLO_APPLICATION_URL, or give it with --url.',
      )
    const address = `${base}${COMMERCE_WEBHOOK_PATH}`
    const shop = boundedCommerce(config.commerce)
    if (!shop.subscribeWebhooks)
      this.fail(
        'refused',
        `${shop.name} is subscribed by hand.`,
        `Send its product and collection changes to ${address}.`,
      )
    let topics: string[]
    try {
      topics = await shop.subscribeWebhooks(address, { signal: new AbortController().signal })
    } catch (error) {
      this.fail('unavailable', error instanceof Error ? error.message : String(error))
    }
    this.say(`  subscribed  ${address}`)
    this.say(`  to          ${topics.length > 0 ? topics.join(', ') : 'nothing'}`)
    return { address, topics }
  }
}
