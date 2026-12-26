import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeField } from '../../support/change-field.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'

/** A dictionary item renamed, its translations kept (story 591). */
export default class DictionaryRename extends BaseCommand {
  static override summary = 'rename a dictionary item, keeping its translations'
  static override description =
    'Refused when another item has the new name. A template or page that names the item by its old name shows the old name as written until it is changed too.'
  static override examples = ['<%= config.bin %> dictionary rename Nav.Home Nav.Start']
  static override args = {
    name: Args.string({ required: true, description: "the item's name" }),
    'new-name': Args.string({ required: true, description: 'what it is called from now on' }),
  }
  static override flags = { accept: acceptFlag, 'dry-run': dryRun, ...profileFlags }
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
      { name: 'name', type: 'string', description: 'the new name' },
      { name: 'changed', type: 'boolean' },
      changeField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryRename)
    const dry = flags['dry-run']
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const {
      key,
      name,
      changed,
      change = null,
    } = await site.renameDictionaryItem({
      name: args.name,
      to: args['new-name'],
      dryRun: dry,
    })
    this.changedNothing = !changed
    this.auditKey = key
    this.say(`  ${dry ? 'would rename' : 'renamed'} ${args.name} to ${name}`)
    return { key, name, changed, change }
  }
}
