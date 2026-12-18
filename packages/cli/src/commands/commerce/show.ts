import { boundedCommerce, type CommerceConnector } from '@crombolo/core'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

const PAGE = 250
/** How long counting the products may take in all; each call has the connector's own limit. */
const COUNT_MS = 30_000

/** Story 641: the shop the site sells from, whether it answers, and how many products it has. */
export default class CommerceShow extends BaseCommand {
  static override summary = 'the shop this site sells from, and whether it answers'
  static override description =
    "Names the shop in crombolo.config.ts, asks it for its products, and says how many it has. Exits 20 when it does not answer, saying why. No setting's secret is shown."
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'named', type: 'boolean', description: 'whether the site names a shop' },
      { name: 'platform', type: 'string', description: 'the connector: Shopify, Sample' },
      { name: 'store', type: 'string', description: 'the store, by its address' },
      { name: 'answering', type: 'boolean' },
      { name: 'products', type: 'integer' },
      { name: 'problem', type: 'string', description: 'why it did not answer' },
    ],
    outcomes: ['problems_found'],
  } as const

  async run() {
    await this.parse(CommerceShow)
    const config = await siteConfig()
    if (!config.commerce) {
      this.say('This site names no shop.')
      return { named: false }
    }
    const shop = boundedCommerce(config.commerce)
    const store = shop.store
    const line = (label: string, value: string) => this.say(`  ${label.padEnd(10)} ${value}`)
    line('shop', store ? `${shop.name} ${store}` : shop.name)
    const about = { named: true, platform: shop.name, ...(store ? { store } : {}) }
    try {
      const products = await countProducts(shop)
      line('answering', 'yes')
      line('products', String(products))
      return { ...about, answering: true, products }
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error)
      line('answering', `no: ${problem}`)
      this.outcome = 'problems_found'
      return { ...about, answering: false, problem }
    }
  }
}

async function countProducts(shop: CommerceConnector): Promise<number> {
  const signal = AbortSignal.timeout(COUNT_MS)
  let count = 0
  let after: string | undefined
  do {
    const page = await shop.handles(
      'product',
      { first: PAGE, ...(after ? { after } : {}) },
      { context: { culture: '' }, signal },
    )
    count += page.items.length
    after = page.next
  } while (after)
  return count
}
