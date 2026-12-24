import { DictionaryRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeDictionaryItem } from '../../support/dictionary.ts'
import { dryRun } from '../../support/flags.ts'
import { siteConfig } from '../../support/site.ts'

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
    ],
    errors: ['not_found', 'refused', 'usage'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryMove)
    const parent = flags.parent ? await this.parentNamed(flags.parent) : null
    const dry = flags['dry-run']
    let same = false
    const { item } = await changeDictionaryItem(args.name, { dryRun: dry }, async (repo, item) => {
      same = item.parentKey === (parent?.key ?? null)
      return {
        result: same ? 'Success' : await repo.move(item.key, parent?.key ?? null),
        value: undefined,
      }
    })
    if (dry || same) this.changedNothing = true
    this.auditKey = item.key
    const where = parent ? `under ${parent.name}` : 'to the top'
    this.say(
      `  ${same ? `${args.name} is already ${parent ? `under ${parent.name}` : 'at the top'}` : `${dry ? 'would move' : 'moved'} ${args.name} ${where}`}`,
    )
    return { key: item.key, parent: parent?.name ?? null, changed: !dry && !same }
  }

  private async parentNamed(name: string) {
    const { db } = await bootstrapDatabase(await siteConfig())
    try {
      const found = await new DictionaryRepository(db).byName(name)
      if (!found) throw new CliError('not_found', `There is no dictionary item ${name}.`)
      return found
    } finally {
      await db.close()
    }
  }
}
