import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeField } from '../../support/change-field.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'

/** A dictionary item removed, and with --children what is below it (story 591). */
export default class DictionaryRemove extends BaseCommand {
  static override summary = 'remove a dictionary item and its translations'
  static override description =
    'An item with items below it is refused unless --children says they go too. A template or page that names a removed item shows its name as written.'
  static override examples = [
    '<%= config.bin %> dictionary remove Nav.Old',
    '<%= config.bin %> dictionary remove Footer --children --dry-run',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the item's name" }),
  }
  static override flags = {
    accept: acceptFlag,
    children: Flags.boolean({ summary: 'remove the items below it too' }),
    'dry-run': dryRun,
    ...profileFlags,
  }
  static override audit = {
    category: 'settings',
    action: 'Delete',
    entityType: 'DictionaryItem',
  } as const
  static override access = 'site' as const
  static override section = 'translation' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'removed',
        type: 'array',
        items: { type: 'string' },
        description: 'the names removed, the item first',
      },
      { name: 'changed', type: 'boolean' },
      changeField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryRemove)
    const dry = flags['dry-run']
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const {
      key,
      removed,
      changed,
      change = null,
    } = await site.removeDictionaryItem({
      name: args.name,
      children: flags.children,
      dryRun: dry,
    })
    this.changedNothing = !changed
    this.auditKey = key
    for (const name of removed) this.say(`  ${dry ? 'would remove' : 'removed'} ${name}`)
    return { removed, changed, change }
  }
}
