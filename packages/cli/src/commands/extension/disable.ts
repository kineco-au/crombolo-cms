import { BaseCommand } from '../../base.ts'
import {
  askOfForms,
  disableFlags,
  disableSpec,
  formsWith,
  switchArgs,
  switchBundle,
} from '../../support/bundle-switch.ts'

export default class ExtensionDisable extends BaseCommand {
  static override summary = "turn a bundle's server features off, here or on another site"
  static override description =
    'Its pages, jobs and screens stop or start at once, with no restart, as Disable and Enable do in Settings, under Bundles. Any forms using its fields are named, and it asks before going on, unless --yes. On a hosted site it needs CROMBOLO_REMOTE_ACCESS=all and an administrator.'
  static override examples = [
    '<%= config.bin %> extension disable redirects',
    '<%= config.bin %> extension disable redirects --profile production',
  ]
  static override args = switchArgs
  static override flags = disableFlags
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = disableSpec

  async run() {
    const { args, flags } = await this.parse(ExtensionDisable)
    const forms = await formsWith(args.name, flags)
    await askOfForms(this, args.name, forms, flags.yes)
    return { ...(await switchBundle(this, args.name, flags, false)), forms }
  }
}
