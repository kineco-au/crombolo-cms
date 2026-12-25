import type { DictionaryRepository } from '@crombolo/data'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeDictionaryItem } from '../../support/dictionary.ts'
import { dryRun } from '../../support/flags.ts'

/** The names below an item, nearest first. */
async function namesBelow(repo: DictionaryRepository, key: string): Promise<string[]> {
  const names: string[] = []
  for (const child of await repo.children(key))
    names.push(child.name, ...(await namesBelow(repo, child.key)))
  return names
}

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
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryRemove)
    const dry = flags['dry-run']
    if (dry) this.changedNothing = true
    const { item, value: below } = await changeDictionaryItem(
      args.name,
      { dryRun: dry },
      async (repo, item) => {
        const below = await namesBelow(repo, item.key)
        if (below.length > 0 && !flags.children)
          throw new CliError(
            'refused',
            `${args.name} was not removed: ${below.length} item(s) are below it.`,
            { hint: 'Add --children to remove them too, or move them first.' },
          )
        return { result: await repo.delete(item.key), value: below }
      },
    )
    this.auditKey = item.key
    const removed = [args.name, ...below]
    for (const name of removed) this.say(`  ${dry ? 'would remove' : 'removed'} ${name}`)
    return { removed, changed: !dry }
  }
}
