import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeField } from '../../support/change-field.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'

/** A dictionary item moved under another, or to the top, with what is below it (story 591). */
export default class DictionaryMove extends BaseCommand {
  static override summary = 'move a dictionary item, with the items below it'
  static override description = 'Refused when the place is the item itself or one below it.'
  static override examples = [
    '<%= config.bin %> dictionary move Nav.Start --parent Nav',
    '<%= config.bin %> dictionary move Footer --top',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the item's name" }),
  }
  static override flags = {
    accept: acceptFlag,
    parent: Flags.string({
      summary: 'the item it goes under',
      helpValue: '<name>',
      exactlyOne: ['parent', 'top'],
    }),
    top: Flags.boolean({ summary: 'to the top of the dictionary', exactlyOne: ['parent', 'top'] }),
    'dry-run': dryRun,
    ...profileFlags,
  }
  static override audit = {
    category: 'settings',
    action: 'Move',
    entityType: 'DictionaryItem',
  } as const
  static override access = 'site' as const
  static override section = 'translation' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'parent', type: 'string', nullable: true, description: 'null at the top' },
      { name: 'changed', type: 'boolean' },
      changeField,
    ],
    errors: ['not_found', 'refused', 'usage'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryMove)
    const dry = flags['dry-run']
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const {
      key,
      parent,
      same,
      changed,
      change = null,
    } = await site.moveDictionaryItem({
      name: args.name,
      parent: flags.parent,
      dryRun: dry,
    })
    this.changedNothing = !changed
    this.auditKey = key
    const did = `${dry ? 'would move' : 'moved'} ${args.name} ${parent === null ? 'to the top' : `under ${parent}`}`
    this.say(
      `  ${same ? `${args.name} is already ${parent === null ? 'at the top' : `under ${parent}`}` : did}`,
    )
    return { key, parent, changed, change }
  }
}
