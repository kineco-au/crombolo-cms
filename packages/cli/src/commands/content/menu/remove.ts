import { removeMenuItem } from '@crombolo/server/content-commands'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import {
  andBelow,
  changedJson,
  menuArgs,
  menuWriteFlags,
  menuWriteSpec,
  sayChanged,
} from '../../../support/menus.ts'

/** An item taken out of a menu (story 361), with the items below it. */
export default class ContentMenuRemove extends BaseCommand {
  static override summary = 'remove a menu item, and the items below it'
  static override description =
    'The menu’s draft changes: --publish takes it live. The pages an item linked to are not touched.'
  static override examples = [
    '<%= config.bin %> content menu remove main "About us/Our team"',
    '<%= config.bin %> content menu remove footer Shop --publish',
  ]
  static override args = {
    ...menuArgs,
    item: Args.string({
      required: true,
      description: 'the item: its labels from the top, or its key',
    }),
  }
  static override flags = menuWriteFlags
  static override access = 'site' as const
  static override section = 'library' as const
  static override spec = {
    ...menuWriteSpec,
    outputFields: [
      ...menuWriteSpec.outputFields,
      { name: 'removed', type: 'integer', description: 'the item and the items below it' },
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentMenuRemove)
    const removed = await removeMenuItem(askedHere(), {
      menu: args.alias,
      item: args.item,
      publish: flags.publish,
      dryRun: flags['dry-run'],
    })
    sayChanged(this, removed, `removed "${removed.label}"${andBelow(removed.below)}`)
    const { changed, published, ...rest } = changedJson(removed)
    return { ...rest, removed: removed.below + 1, changed, published }
  }
}
