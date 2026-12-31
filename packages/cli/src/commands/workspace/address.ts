import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  onSite,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'

export default class WorkspaceAddress extends BaseCommand {
  static override summary = 'where a workspace’s site is looked at, as you'
  static override description =
    "Prints a link that lets you in to the workspace's site, once, within 5 minutes. For this folder's own site it is at the site's application address, or, with none set, where `crombolo start` serves it on this machine; when the site isn't running, it says so and gives the address it will have."
  static override examples = ['<%= config.bin %> workspace address "Spring sale"']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = {
    ...siteFlags,
    path: Flags.string({ summary: 'a page on it', default: '/' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'url', type: 'string' }],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceAddress)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const opened = await site.json<{ url: string }>('POST', `workspaces/${chosen?.key}/open`, {
        path: flags.path,
      })
      this.say(`  ${opened.url}`)
      if (await site.stopped?.())
        this.warning(
          'The site is not running. Start it with `crombolo start`, then open the link within 5 minutes.',
        )
      return { url: opened.url }
    })
  }
}
