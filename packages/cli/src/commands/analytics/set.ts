import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import {
  type AnalyticsSetupView,
  setupFields,
  setupLines,
  websiteQuery,
  withAnalytics,
} from '../../support/analytics.ts'
import { envSafe, withEnvValues } from '../../support/env-file.ts'
import { interactive, readSecret, readStdin } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { cwd, hasSite } from '../../support/site.ts'
import { whereField } from '../../support/site-flags.ts'

/** Sets up the analytics tool for every website, or one (story 602). */
export default class AnalyticsSet extends BaseCommand {
  static override summary = 'set up the analytics tool this site counts visits with'
  static override description = [
    'Each --value is one thing the tool’s setup asks for, by its name: `--value site=example.com` for Plausible. `analytics show` lists them.',
    '--key asks for the tool’s key, or reads it from stdin when one is piped in, and writes it into the site’s .env as the variable the tool reads, PLAUSIBLE_API_KEY for Plausible. It is never printed. One key serves every website. A running site takes it up when it restarts. A hosted site’s key is set in its host’s environment, so --key with --profile is refused.',
    '--website gives one website a setup of its own; --off with it counts nothing on that website.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> analytics set --tool plausible --value site=harbourstone.example',
    'printf "%s\\n" "$PLAUSIBLE_KEY" | <%= config.bin %> analytics set --key',
    '<%= config.bin %> analytics set --website shop.example --off',
  ]
  static override flags = {
    tool: Flags.string({ summary: 'the tool, by its name: plausible', helpValue: '<tool>' }),
    value: Flags.string({
      summary: 'one thing the setup asks for, as name=value',
      helpValue: '<name=value>',
      multiple: true,
    }),
    key: Flags.boolean({
      summary: "ask for the key, or read it from stdin, and write it into the site's .env",
    }),
    off: Flags.boolean({ summary: 'count nothing on the website given', dependsOn: ['website'] }),
    website: Flags.string({
      summary: 'one website, by its domain, name or key; every website when left out',
      helpValue: '<website>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...setupFields],
    errors: ['usage', 'auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsSet)
    const values: Record<string, string> = {}
    for (const pair of flags.value ?? []) {
      const at = pair.indexOf('=')
      if (at < 1) throw new CliError('usage', `--value ${pair} is not name=value.`)
      values[pair.slice(0, at).trim()] = pair.slice(at + 1).trim()
    }
    if (flags.off && (flags.tool || flags.value?.length || flags.key))
      throw new CliError('usage', '--off counts nothing: give no tool, values or key beside it.')
    if (flags.key && flags.website)
      throw new CliError('usage', 'One key serves every website: give no --website beside --key.')
    if (flags.key && flags.profile)
      throw new CliError('refused', "A hosted site's key is set in its host's environment.", {
        hint: 'Give it to whoever hosts the site, as the variable `analytics show` names.',
      })
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const query = websiteQuery(flags.website)
      const before = await site.json<AnalyticsSetupView>('GET', `analytics/setup${query}`)
      if (flags.key) await this.#writeKey(before, flags.tool)
      if (flags.key && !flags.tool && !flags.value?.length) {
        const view = await site.json<AnalyticsSetupView>('GET', `analytics/setup${query}`)
        this.say(`  ${where}`)
        for (const line of setupLines(view)) this.say(line)
        return { where, ...view }
      }
      let body: unknown = { off: true }
      if (!flags.off) {
        const toolId =
          flags.tool ??
          before.tool?.id ??
          (before.tools.length === 1 ? before.tools[0]?.id : undefined)
        const tool = before.tools.find((t) => t.id === toolId)
        if (!tool)
          throw new CliError(
            'usage',
            before.tools.length === 0
              ? 'This site has no analytics tool.'
              : `Choose a tool with --tool: ${before.tools.map((t) => t.id).join(', ')}.`,
          )
        const unknown = Object.keys(values).filter((id) => !tool.fields.some((f) => f.id === id))
        if (unknown.length > 0)
          throw new CliError('usage', `${tool.name} asks for no ${unknown.join(', ')}.`, {
            hint: `It asks for ${tool.fields.map((f) => f.id).join(', ')}.${tool.secret ? ` Its ${tool.secret.label} is given with --key.` : ''}`,
          })
        const kept = before.tool?.id === tool.id ? before.values : {}
        body = { tool: tool.id, values: { ...kept, ...values } }
      }
      const view = await site.json<AnalyticsSetupView>('PUT', `analytics/setup${query}`, body)
      this.say(`  ${where}`)
      for (const line of setupLines(view)) this.say(line)
      return { where, ...view }
    })
  }

  /** The tool's key, read without echo or from stdin, written into the site's `.env`. */
  async #writeKey(view: AnalyticsSetupView, named: string | undefined) {
    const id = named ?? view.tool?.id ?? (view.tools.length === 1 ? view.tools[0]?.id : undefined)
    const tool = view.tools.find((t) => t.id === id)
    if (!tool)
      throw new CliError(
        'usage',
        view.tools.length === 0
          ? 'This site has no analytics tool.'
          : `Choose a tool with --tool: ${view.tools.map((t) => t.id).join(', ')}.`,
      )
    const secret = tool.secret
    if (!secret) throw new CliError('usage', `${tool.name} has no key.`)
    if (!hasSite())
      throw new CliError('refused', 'There is no site here.', {
        hint: 'Run it in the site folder, beside crombolo.config.ts.',
      })
    const key = interactive() ? await readSecret(`  ${secret.label}: `) : (await readStdin()).trim()
    if (!key) throw new CliError('usage', `The ${secret.label} is missing.`)
    if (!envSafe(key))
      throw new CliError(
        'usage',
        `The ${secret.label} has spaces, quotes or characters a .env would change.`,
      )
    const file = join(cwd(), '.env')
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const { text } = withEnvValues(before, { [secret.variable]: key })
    writeFileSync(file, text, existsSync(file) ? {} : { mode: 0o600 })
    this.say(`  Set ${secret.variable} in .env. A running site takes it up when it restarts.`)
  }
}
