import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { envSafe, withEnvValues } from '../../support/env-file.ts'
import { readStdin } from '../../support/prompt.ts'
import { cwd, hasSite } from '../../support/site.ts'

const SETTING = 'DEEPL_API_KEY'

/** Story 600: a DeepL key written into the site's `.env`. */
export default class TranslationSet extends BaseCommand {
  static override summary = "write a DeepL key into the site's .env"
  static override description =
    "Sets DEEPL_API_KEY in this site's .env, replacing any already there and keeping every other line. It is the key `deepl()` reads when crombolo.config.ts names it as `translation`. --stdin reads the key from stdin, so it stays out of the shell's history. A running site takes it up when it restarts; `crombolo translation connector` then says which languages DeepL offers. The key is never printed."
  static override examples = [
    '<%= config.bin %> translation set --key <key>',
    'printf "%s\\n" "$DEEPL_KEY" | <%= config.bin %> translation set --stdin',
  ]
  static override flags = {
    key: Flags.string({ summary: 'the DeepL API key', helpValue: '<key>' }),
    stdin: Flags.boolean({ summary: 'read the key from stdin' }),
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
    const { flags } = await this.parse(TranslationSet)
    if (flags.stdin && flags.key)
      this.fail('usage', '--stdin reads the key: give no --key beside it.')
    let key = flags.key
    if (flags.stdin) {
      const lines = (await readStdin())
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      if (lines.length !== 1) this.fail('usage', 'stdin needs one line: the key.')
      key = lines[0]
    }
    if (!key) this.fail('usage', 'The key is missing.', 'Give --key, or --stdin to read it.')
    if (!envSafe(key))
      this.fail('usage', 'The key has spaces, quotes or characters a .env would change.')
    if (!hasSite())
      this.fail(
        'refused',
        'There is no site here.',
        'Run it in the site folder, beside crombolo.config.ts.',
      )
    const file = join(cwd(), '.env')
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const { text, replaced } = withEnvValues(before, { [SETTING]: key })
    writeFileSync(file, text, existsSync(file) ? {} : { mode: 0o600 })
    this.say(`Set ${SETTING} in .env.`)
    return { file, set: [SETTING], replaced }
  }
}
