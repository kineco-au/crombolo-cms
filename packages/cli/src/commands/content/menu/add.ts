import { addMenuItem } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import {
  changedJson,
  menuArgs,
  menuWriteFlags,
  menuWriteSpec,
  placeFlags,
  sayChanged,
} from '../../../support/menus.ts'

/** An item added to a menu (story 361): a page, a media item, an address or a heading. */
export default class ContentMenuAdd extends BaseCommand {
  static override summary = 'add an item to a menu: a page, a media item, an address, or a heading'
  static override description = [
    'The link is read as content files read one: an address with a scheme (https://…), else a media item’s path, else a page’s path, `/Home/About`. --label is shown instead of the page’s name; with no link, it makes a heading that only holds the items below it.',
    'It goes last at the top of the menu unless --under, --first, --before or --after say otherwise. An item is named by its labels from the top, as `content menu show` prints them.',
    'The menu’s draft changes: --publish takes it live, so templates and the Delivery API follow.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content menu add main /Home/About --label "About us"',
    '<%= config.bin %> content menu add main "/Home/About/Our team" --under "About us" --publish',
    '<%= config.bin %> content menu add footer https://example.org/shop --label Shop --target _blank',
    '<%= config.bin %> content menu add main --label More --before Contact',
  ]
  static override args = {
    ...menuArgs,
    link: Args.string({
      required: false,
      description: 'what it links to: a page path, a media path or an address; none for a heading',
    }),
  }
  static override flags = {
    label: Flags.string({
      summary: "what it says, instead of the page's name",
      helpValue: '<text>',
    }),
    target: Flags.string({
      summary: 'where the link opens: _blank for a new tab',
      helpValue: '_blank',
    }),
    ...placeFlags,
    ...menuWriteFlags,
  }
  static override access = 'site' as const
  static override section = 'library' as const
  static override spec = menuWriteSpec

  async run() {
    const { args, flags } = await this.parse(ContentMenuAdd)
    const { under, first, before, after } = flags
    const added = await addMenuItem(askedHere(), {
      menu: args.alias,
      link: args.link,
      label: flags.label,
      target: flags.target,
      place: { under, first, before, after },
      publish: flags.publish,
      dryRun: flags['dry-run'],
    })
    sayChanged(this, added, `added "${added.label}"${added.under ? ` under "${added.under}"` : ''}`)
    return changedJson(added)
  }
}
