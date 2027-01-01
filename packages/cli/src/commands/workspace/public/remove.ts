import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../../support/workspace-commands.ts'

export default class WorkspacePublicRemove extends BaseCommand {
  static override summary = 'remove a public file in a workspace, or take out one it added'
  static override description =
    'The file is gone from the site when the workspace is published with its removal accepted, and reverting that puts it back.'
  static override examples = [
    '<%= config.bin %> workspace public remove "Spring sale" images/old-logo.png',
    '<%= config.bin %> workspace public remove "Spring sale" fonts/old.woff2 --profile riverside --env production',
  ]
  static override args = {
    workspace: workspaceArg,
    path: Args.string({ required: true, description: 'its path in the site’s public folder' }),
  }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'path', type: 'string' }],
    errors: ['usage', 'auth', 'refused', 'conflict', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePublicRemove)
    const path = args.path.replace(/^\/+/, '').replace(/^public\//, '')
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const done = await site.json<{ path: string }>(
        'DELETE',
        `workspaces/${chosen?.key}/public-files?path=${encodeURIComponent(path)}`,
      )
      this.say(`  removed ${done.path}`)
      return { path: done.path }
    })
  }
}
