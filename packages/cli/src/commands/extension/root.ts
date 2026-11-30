import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { cliActor, withLocalBundles } from '../../support/bundles.ts'

/** Places an installed extension's root page (story 459), for a site that installs elsewhere. */
export default class ExtensionRoot extends BaseCommand {
  static override summary =
    "place an installed extension's root page, check it can be, or remove a removed one's"
  static override description =
    'An extension that owns a part of the site (its crombolo.root) has a root page there, under the page at its parent path. Installing it in Settings, or with `crombolo extension install`, makes the page; a site whose extensions are installed some other way makes it with this. One that carries content has its root made by its content, so it is only checked. --check says why it could not be placed, and changes nothing: a path another page, route or extension has, no page at its parent path, or no type of that name. --remove sends the root of an extension no longer installed, and what is under it, to the recycle bin, as removing it in Settings does, for a site whose extensions are removed some other way; name it by its bundle id.'
  static override examples = [
    '<%= config.bin %> extension root @acme/shop',
    '<%= config.bin %> extension root @acme/shop --check',
    '<%= config.bin %> extension root acme-shop --remove',
  ]
  static override args = {
    name: Args.string({ required: true, description: 'the package name, or its bundle id' }),
  }
  static override flags = {
    check: Flags.boolean({
      summary: 'only say why it could not be placed',
      exclusive: ['remove'],
    }),
    remove: Flags.boolean({
      summary: 'send the root of an extension no longer installed to the recycle bin',
    }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'placed', type: 'boolean' },
      { name: 'removed', type: 'boolean' },
    ],
    errors: ['usage', 'refused', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ExtensionRoot)
    const outcome = await withLocalBundles((admin) =>
      flags.remove
        ? admin.removeRoot(cliActor(), args.name)
        : admin.placeRoot(cliActor(), args.name, { check: flags.check }),
    )
    if (!outcome.ok)
      throw new CliError(outcome.status === 404 ? 'not_found' : 'refused', outcome.message)
    this.say(`  ${outcome.message}`)
    return { name: args.name, placed: outcome.placed === true, removed: outcome.removed === true }
  }
}
