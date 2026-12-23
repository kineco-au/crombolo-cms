import type { FormSettingDeclaration } from '@crombolo/core'
import { type ExtensionOffer, extensionOffers, type InstalledBundles } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { switchArgs } from '../../support/bundle-switch.ts'
import { remoteBundles, withLocalBundles } from '../../support/bundles.ts'
import { profileFlags } from '../../support/remote.ts'

type Item = InstalledBundles['items'][number]

const setting = ({ key, kind, required }: FormSettingDeclaration) =>
  `${key} (${kind}${required ? ', required' : ''})`

/** One installed extension, with what it offers the site's forms (story 750). */
export default class ExtensionShow extends BaseCommand {
  static override summary =
    "one extension, with the fields and functions it offers the site's forms, here or on another site"
  static override description =
    "Each field by the name a form's type gives it, `acme-forms/postcode`, with what it stores and the settings it takes; each function by the name an action calls; and the forms that use its fields. Here, a granted extension is started for as long as it takes to ask it. One that is not granted is not started, so what it offers is not known."
  static override examples = [
    '<%= config.bin %> extension show acme-forms',
    '<%= config.bin %> extension show acme-forms --profile production',
  ]
  static override args = switchArgs
  static override flags = profileFlags
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'id', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'package', type: 'string' },
      { name: 'version', type: 'string' },
      { name: 'on', type: 'boolean' },
      {
        name: 'fields',
        type: 'array',
        items: { type: 'object' },
        description: 'each by its name, with its label, what it stores and its settings',
      },
      { name: 'functions', type: 'array', items: { type: 'string' } },
      {
        name: 'unknown',
        type: 'string',
        nullable: true,
        description: 'why what it offers is not known',
      },
      { name: 'forms', type: 'array', items: { type: 'object' } },
      { name: 'remote', type: 'string', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ExtensionShow)
    const site = hostedOrHere(flags)
    const its = ({ items }: InstalledBundles): Item => {
      const item = items.find((one) => one.id === args.name || one.packageName === args.name)
      if (item) return item
      throw new CliError('not_found', `No extension called "${args.name}" is installed.`, {
        hint: '`crombolo extension list` lists them.',
      })
    }
    const { item, offer }: { item: Item; offer: Omit<ExtensionOffer, 'id'> } = site
      ? await remoteBundles(site)
          .then((remote) => remote.installed())
          .then((installed) => {
            const item = its(installed)
            const off = item.on ? {} : { unknown: 'it is not on' }
            return { item, offer: { fields: [], functions: [], ...off, ...item.offers } }
          })
      : await withLocalBundles(async (admin, _siteDir, { config }) => {
          const item = its(await admin.installed())
          const [offer] = item.id ? await extensionOffers(config, [item.id]) : []
          return { item, offer: offer ?? { fields: [], functions: [] } }
        })
    const { fields, functions, unknown = null } = offer
    const forms = item.forms ?? []
    this.say(`  ${item.name}  ${item.packageName}@${item.version}  ${item.on ? 'on' : 'off'}`)
    if (unknown) this.say(`  offers     not known: ${unknown}`)
    for (const field of fields)
      this.say(
        `  field      ${field.name}  ${field.label}, ${field.stores}${field.settings.length > 0 ? `; ${field.settings.map(setting).join(', ')}` : ''}`,
      )
    for (const name of functions) this.say(`  function   ${name}`)
    for (const form of forms) this.say(`  used by    ${form.name} (${form.fields.join(', ')})`)
    return {
      id: item.id ?? args.name,
      name: item.name,
      package: item.packageName,
      version: item.version,
      on: item.on === true,
      fields,
      functions,
      unknown,
      forms,
      remote: site?.name ?? null,
    }
  }
}
