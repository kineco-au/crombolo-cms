import { dirname, resolve } from 'node:path'
import { boundedCommerce, catalogueProblems, type StockReport } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

/** Story 578: a catalogue file written into the site's shop. */
export default class CommerceStock extends BaseCommand {
  static override summary = "write a catalogue file's products into the shop"
  static override description =
    "Reads a catalogue file (a module exporting defineCatalogue(...)) and writes its collections and products into the shop the site sells from, matched by handle: a new one is added, one that differs is updated, and nothing the file does not name is changed or removed. A new variant's stock is set from the file; an existing one's is kept unless --reset-stock is given. Writing needs the platform's own app that may write, never the site's: for Shopify, SHOPIFY_WRITE_CLIENT_ID and SHOPIFY_WRITE_CLIENT_SECRET, or SHOPIFY_ADMIN_WRITE_TOKEN for an app with a permanent token."
  static override examples = [
    '<%= config.bin %> commerce stock catalogue.ts --dry-run',
    '<%= config.bin %> commerce stock catalogue.ts',
    '<%= config.bin %> commerce stock catalogue.ts --reset-stock',
  ]
  static override args = {
    file: Args.string({ description: 'the catalogue file', required: true }),
  }
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'reset-stock': Flags.boolean({
      summary: "set every variant's stock to the file's, not only a new one's",
    }),
    token: Flags.string({
      summary: 'the token to write with',
      helpValue: '<token>',
      env: 'SHOPIFY_ADMIN_WRITE_TOKEN',
    }),
    'client-id': Flags.string({
      summary: 'the app to write with, in place of a token',
      helpValue: '<id>',
      env: 'SHOPIFY_WRITE_CLIENT_ID',
    }),
    'client-secret': Flags.string({
      summary: "that app's secret; better in the environment than on the command line",
      helpValue: '<secret>',
      env: 'SHOPIFY_WRITE_CLIENT_SECRET',
    }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      { name: 'shop', type: 'string', description: 'the store written to, by its address' },
      {
        name: 'inMemory',
        type: 'boolean',
        description: 'held in memory only: nothing written is kept',
      },
      { name: 'products', type: 'array', items: { type: 'object' } },
      { name: 'collections', type: 'array', items: { type: 'object' } },
      { name: 'untouched', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'refused', 'not_found', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(CommerceStock)
    const clientId = flags['client-id']
    const clientSecret = flags['client-secret']
    if (Boolean(clientId) !== Boolean(clientSecret))
      this.fail(
        'usage',
        `The app to write with needs its ${clientId ? 'secret' : 'id'} too.`,
        'Set SHOPIFY_WRITE_CLIENT_ID and SHOPIFY_WRITE_CLIENT_SECRET.',
      )
    if (clientId && flags.token)
      this.fail('usage', 'Give a token or an app to write with, not both.')
    const config = await siteConfig()
    if (!config.commerce)
      this.fail(
        'refused',
        'This site names no shop.',
        'Name one as commerce in crombolo.config.ts.',
      )
    const shop = boundedCommerce(config.commerce)
    if (!shop.stock) this.fail('refused', `${shop.name} cannot be stocked from a file.`)
    const path = resolve(args.file)
    let loaded: Record<string, unknown>
    try {
      loaded = await import(path)
    } catch (error) {
      if (!(await Bun.file(path).exists())) this.fail('not_found', `There is no file ${args.file}.`)
      this.fail(
        'usage',
        `${args.file} could not be read: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    const catalogue = loaded.default ?? loaded.catalogue
    const problems = catalogueProblems(catalogue)
    if (problems.length > 0)
      this.fail(
        'usage',
        `${args.file} is not a catalogue:\n${problems.map((p) => `  ${p}`).join('\n')}`,
        'Export defineCatalogue({ collections, products }) as its default.',
      )
    let report: StockReport
    try {
      report = await shop.stock(
        catalogue as Parameters<NonNullable<typeof shop.stock>>[0],
        {
          dryRun: flags['dry-run'] === true,
          resetStock: flags['reset-stock'] === true,
          ...(flags.token ? { token: flags.token } : {}),
          ...(clientId && clientSecret ? { app: { clientId, clientSecret } } : {}),
          baseDir: dirname(path),
        },
        { signal: new AbortController().signal },
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.fail(/refused/.test(message) ? 'refused' : 'unavailable', message)
    }
    this.#report(report, shop.name, flags['dry-run'] === true)
    return report
  }

  #report(report: StockReport, platform: string, dryRun: boolean) {
    this.say(
      report.inMemory
        ? `${platform}, held in memory: nothing is kept once this command ends.`
        : `${platform}${report.shop ? ` ${report.shop}` : ''}:`,
    )
    for (const c of report.collections)
      if (c.outcome !== 'unchanged') this.say(`  ${c.outcome.padEnd(10)} collection ${c.handle}`)
    for (const p of report.products) {
      const what = p.outcome === 'updated' ? `: ${p.changed.join(', ')}` : ''
      this.say(`  ${p.outcome.padEnd(10)} ${p.title}${what}`)
      for (const v of p.variants)
        if (v.stock === 'set') this.say(`               ${v.sku}: stock set to ${v.file}`)
        else if (v.stock === 'differs')
          this.say(`               ${v.sku}: the shop has ${v.shop ?? 'none'}, the file ${v.file}`)
    }
    const count = (outcome: string) => report.products.filter((p) => p.outcome === outcome).length
    this.say(
      `\n${report.products.length} products: ${count('created')} created, ${count('updated')} updated, ${count('unchanged')} unchanged.`,
    )
    if (report.untouched.length > 0)
      this.say(
        `${report.untouched.length} in the shop are not in the file, and were left as they are.`,
      )
    if (report.products.some((p) => p.variants.some((v) => v.stock === 'differs')))
      this.say("Stock the shop holds was kept: --reset-stock sets it to the file's.")
    if (dryRun) this.say('Nothing was changed (--dry-run).')
  }
}
