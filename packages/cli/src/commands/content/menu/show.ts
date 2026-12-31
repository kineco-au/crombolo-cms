import { BaseCommand } from '../../../base.ts'
import { contentSite } from '../../../support/content-site.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { menuArgs, sayItems } from '../../../support/menus.ts'
import { profileFlags } from '../../../support/remote.ts'

const STATES: Record<string, string> = {
  Draft: 'a draft, not published',
  Published: 'published',
  PublishedPendingChanges: 'published, with changes not published yet',
}

/** A menu's items as a tree (story 361), with whether it is published. */
export default class ContentMenuShow extends BaseCommand {
  static override summary = "a menu's items: each one's label and what it links to"
  static override description = [
    'The menu is named by its alias, the one a template’s `menu()` and the Delivery API use. Each item is given with the items below it; whether it is published, and has changes not published yet, is said first.',
    'An item is named in the other menu commands by its labels from the top, as shown here: `About/Our team`. `-o json` gives each item’s key too, for one whose labels are not enough.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content menu show main',
    '<%= config.bin %> content menu show footer -o json',
  ]
  static override args = menuArgs
  static override flags = { workspace: workspaceFlag, ...profileFlags }
  static override access = 'site' as const
  static override section = 'library' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentMenuShow)
    const site = await contentSite(this, flags)
    const menu = await site.showMenu({ menu: args.alias })
    this.say(`${menu.name}  (${menu.alias})  ${menu.path}`)
    this.say(`  ${STATES[menu.state] ?? menu.state}`)
    if (menu.items.length === 0) this.say('  It has no items yet.')
    else sayItems(this, menu.items)
    return menu
  }
}
