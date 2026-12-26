import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeField } from '../../support/change-field.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'

export default class DictionarySet extends BaseCommand {
  static override summary = 'one translation of a dictionary item, making the item if it is new'
  static override description =
    'A new item goes at the top of the dictionary unless --parent places it. An item that exists stays where it is.'
  static override examples = [
    '<%= config.bin %> dictionary set Nav.Home --culture fr-FR Accueil --parent Nav',
  ]
  static override args = {
    key: Args.string({ required: true, description: "the item's name" }),
    value: Args.string({ required: true, description: 'the translation' }),
  }
  static override flags = {
    accept: acceptFlag,
    culture: Flags.string({
      required: true,
      summary: 'the language of the translation',
      helpValue: '<iso>',
    }),
    parent: Flags.string({
      summary: 'the item a new item goes under',
      helpValue: '<name>',
    }),
    'dry-run': dryRun,
    ...profileFlags,
  }
  static override audit = {
    category: 'settings',
    action: 'Save',
    entityType: 'DictionaryItem',
  } as const
  static override access = 'site' as const
  static override section = 'translation' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'action', type: 'string', description: 'created, updated or unchanged' },
      { name: 'changed', type: 'boolean' },
      changeField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionarySet)
    const dry = flags['dry-run']
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const {
      key,
      action,
      changed,
      change = null,
    } = await site.setDictionaryItem({
      name: args.key,
      culture: flags.culture,
      value: args.value,
      parent: flags.parent,
      dryRun: dry,
    })
    this.changedNothing = !changed
    this.auditKey = key
    this.say(`  ${dry && action !== 'unchanged' ? `would be ${action}` : action}  ${args.key}`)
    return { key: args.key, action, changed, change }
  }
}
