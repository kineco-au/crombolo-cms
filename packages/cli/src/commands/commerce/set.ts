import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { envSafe, withEnvValues } from '../../support/env-file.ts'
import { readStdin } from '../../support/prompt.ts'
import { cwd, hasSite } from '../../support/site.ts'

const SETTINGS = {
  store: 'SHOPIFY_STORE',
  'storefront-token': 'SHOPIFY_STOREFRONT_TOKEN',
  'client-id': 'SHOPIFY_CLIENT_ID',
  'client-secret': 'SHOPIFY_CLIENT_SECRET',
} as const

/** Story 641: a Shopify store's settings written into the site's `.env`. */
export default class CommerceSet extends BaseCommand {
  static override summary = "write a Shopify store's settings into the site's .env"
  static override description =
    "Sets SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in this site's .env, replacing any already there and keeping every other line. They are the Shopify connector's settings, for a site whose shop reads them, as Harbourstone's does; a site naming another platform takes its own. --stdin reads the storefront token and the client secret from stdin, one per line, so they stay out of the shell's history. A running site takes them up when it restarts. `crombolo commerce show` says whether the store answers."
  static override examples = [
    '<%= config.bin %> commerce set --store my-shop --storefront-token <token> --client-id <id> --client-secret <secret>',
    'printf "%s\\n%s\\n" "$TOKEN" "$SECRET" | <%= config.bin %> commerce set --store my-shop --client-id <id> --stdin',
  ]
  static override flags = {
    store: Flags.string({
      required: true,
      summary: 'the store, by its name or its .myshopify.com address',
      helpValue: '<name>',
    }),
    'storefront-token': Flags.string({
      summary: "the Headless storefront's private token",
      helpValue: '<token>',
    }),
    'client-id': Flags.string({
      required: true,
      summary: "the reading app's client ID",
      helpValue: '<id>',
    }),
    'client-secret': Flags.string({
      summary: "the reading app's client secret",
      helpValue: '<secret>',
    }),
    stdin: Flags.boolean({
      summary: 'read the storefront token, then the client secret, from stdin, one per line',
    }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'file', type: 'string', description: 'the .env written' },
      { name: 'set', type: 'array', items: { type: 'string' }, description: 'the settings set' },
      {
        name: 'replaced',
        type: 'array',
        items: { type: 'string' },
        description: 'those already in the file, now replaced',
      },
    ],
    errors: ['usage', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(CommerceSet)
    let token = flags['storefront-token']
    let secret = flags['client-secret']
    if (flags.stdin && (token || secret))
      this.fail(
        'usage',
        '--stdin reads the token and the secret: give neither as a flag beside it.',
      )
    if (flags.stdin) {
      const lines = (await readStdin()).split(/\r?\n/).map((line) => line.trim())
      if (lines.length !== 2 || !lines[0] || !lines[1])
        this.fail('usage', 'stdin needs two lines: the storefront token, then the client secret.')
      ;[token, secret] = lines
    }
    if (!token || !secret)
      this.fail(
        'usage',
        `The ${token ? 'client secret' : 'storefront token'} is missing.`,
        'Give --storefront-token and --client-secret, or --stdin to read them.',
      )
    const given = {
      store: flags.store,
      'storefront-token': token,
      'client-id': flags['client-id'],
      'client-secret': secret,
    }
    for (const [flag, value] of Object.entries(given))
      if (!envSafe(value))
        this.fail(
          'usage',
          `The ${flag.replace('-', ' ')} has spaces, quotes or characters a .env would change.`,
        )
    if (!hasSite())
      this.fail(
        'refused',
        'There is no site here.',
        'Run it in the site folder, beside crombolo.config.ts.',
      )
    const file = join(cwd(), '.env')
    const values = Object.fromEntries(
      Object.entries(SETTINGS).map(([flag, name]) => [name, given[flag as keyof typeof given]]),
    )
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const { text, replaced } = withEnvValues(before, values)
    writeFileSync(file, text, existsSync(file) ? {} : { mode: 0o600 })
    const names = Object.values(SETTINGS)
    this.say(`Set ${names.slice(0, -1).join(', ')} and ${names.at(-1)} in .env.`)
    return { file, set: names, replaced }
  }
}
