import { moveMenuItem } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import {
  andBelow,
  changedJson,
  menuArgs,
  menuWriteFlags,
  menuWriteSpec,
  placeFlags,
  sayChanged,
} from '../../../support/menus.ts'

/** An item put elsewhere in a menu (story 361), with the items below it. */
export default class ContentMenuMove extends BaseCommand {
  static override summary = 'move a menu item, with the items below it'
  static override description = [
    '--under puts it below another item and --top at the top of the menu; with neither it stays in its list. --first, --before and --after say where in that list.',
    'An item cannot go under itself or an item below it. The menu’s draft changes: --publish takes it live.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content menu move main "About us/Our team" --top --after "About us"',
    '<%= config.bin %> content menu move main Contact --first --publish',
  ]
  static override args = {
    ...menuArgs,
    item: Args.string({
      required: true,
      description: 'the item: its labels from the top, or its key',
    }),
  }
  static override flags = {
    ...placeFlags,
    top: Flags.boolean({ summary: 'put it at the top of the menu' }),
    ...menuWriteFlags,
  }
  static override access = 'site' as const
  static override section = 'library' as const
  static override spec = menuWriteSpec

  async run() {
    const { args, flags } = await this.parse(ContentMenuMove)
    const { under, top, first, before, after } = flags
    const moved = await moveMenuItem(askedHere(), {
      menu: args.alias,
      item: args.item,
      place: { under, top, first, before, after },
      publish: flags.publish,
      dryRun: flags['dry-run'],
    })
    const where = moved.under ? ` under "${moved.under}"` : flags.top ? ' to the top' : ''
    sayChanged(this, moved, `moved "${moved.label}"${andBelow(moved.below)}${where}`)
    return changedJson(moved)
  }
}
