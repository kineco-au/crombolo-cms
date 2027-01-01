import type { KeyPair } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { confirm } from '../../support/prompt.ts'
import { signingKey } from '../../support/signing.ts'
import {
  makeKey,
  needsAdministrator,
  noSecretKey,
  otherSecret,
  resealKey,
  trustCommand,
} from '../../support/site-key.ts'

/** This site's own key's public line, for the sites that take its bundles to trust (story 316). */
export default class SiteKey extends BaseCommand {
  static override summary = "this site's public key, which signs the site bundles it makes"
  static override description =
    'Give it to the sites that take this one\'s bundles: `crombolo keys trust <name> "<line>" --site` there, or Settings → Trusted signers.\n\nA key sealed with another secret key can\'t be used. Where you know that secret, --reseal keeps the key, and the sites that trust it still do. Otherwise --new makes another, which each of them must be given.'
  static override examples = [
    '<%= config.bin %> site key',
    '<%= config.bin %> site key --reseal',
    '<%= config.bin %> site key --reseal --from-env OLD_SECRET_KEY',
    '<%= config.bin %> site key --new',
  ]
  static override flags = {
    reseal: Flags.boolean({
      summary: "seal the key with this site's secret key, given the one it was sealed with",
      description: 'The other secret key is typed without echo, or read from stdin.',
      exclusive: ['new'],
    }),
    'from-env': Flags.string({
      summary: 'with --reseal, the variable that holds the other secret key',
      helpValue: '<NAME>',
      dependsOn: ['reseal'],
    }),
    new: Flags.boolean({
      summary: 'make a new key, which the sites that trust this one must be given',
    }),
    yes: Flags.boolean({ char: 'y', summary: 'with --new, do not ask first', dependsOn: ['new'] }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'publicKey', type: 'string' },
      { name: 'fingerprint', type: 'string' },
      { name: 'changed', type: 'boolean', description: 'whether it was sealed again, or is new' },
      {
        name: 'trustAgain',
        type: 'array',
        description:
          'with --new, the sites known here that may trust the old key, and what each runs',
        items: {
          type: 'object',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'where', type: 'string' },
            { name: 'command', type: 'string' },
          ],
        },
      },
    ],
    errors: ['usage', 'not_found', 'refused'],
    confirmationBypassArg: '--yes',
  } as const

  async run() {
    const { flags } = await this.parse(SiteKey)
    if (flags.reseal) return this.reseal(flags['from-env'])
    if (flags.new) return this.make(flags.yes)
    const key = await this.held()
    this.show(key)
    return this.answer(key, false)
  }

  private async held(): Promise<KeyPair> {
    const key = await signingKey(undefined)
    if (!key) throw noSecretKey()
    return key
  }

  private show({ publicKey }: KeyPair) {
    this.say(`  ${publicKey.fingerprint}\n\n  ${publicKey.line}\n`)
  }

  private answer(
    { publicKey }: KeyPair,
    changed: boolean,
    trustAgain: Array<{ name: string; where: string; command: string }> = [],
  ) {
    return {
      publicKey: publicKey.line,
      fingerprint: publicKey.fingerprint,
      changed,
      trustAgain,
    }
  }

  private async reseal(fromEnv: string | undefined) {
    needsAdministrator('`crombolo site key --reseal`')
    const { changed, left } = await resealKey(await otherSecret(fromEnv))
    this.say(
      changed
        ? "  The signing key is sealed with this site's secret key again. It is the same key, so sites that trust it still do."
        : "  The signing key opens with this site's secret key already. Nothing was changed.",
    )
    this.others(left.length)
    return this.answer(await this.held(), changed)
  }

  private async make(yes: boolean) {
    needsAdministrator('`crombolo site key --new`')
    if (!yes)
      await confirm(
        "Make a new signing key? Sites that trust the old one refuse this site's files until they are given the new one. [y/N]",
        { bypass: '--yes' },
      )
    const { key, siteName, known, left } = await makeKey()
    this.show(key)
    const command = trustCommand(siteName, key.publicKey.line)
    if (known.length > 0) this.say('Give the new key to each site that trusted the old one:')
    for (const { name, where } of known) this.say(`  ${name}  ${where}\n    ${command}`)
    this.say("Other sites may trust this one too. This site can't tell which.")
    if (known.length === 0) this.say(`On each: ${command}`)
    this.others(left.length)
    return this.answer(
      key,
      true,
      known.map((site) => ({ ...site, command })),
    )
  }

  private others(left: number) {
    if (left > 0) this.say('`crombolo status` lists what else must be typed again.')
  }
}
