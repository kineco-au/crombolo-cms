import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../../support/workspace-commands.ts'

export default class WorkspaceCodeRemove extends BaseCommand {
  static override summary =
    'remove a file of the site’s own code in a workspace, or take out one it added'
  static override description =
    'The file is gone from the site when the workspace is published with its removal accepted, and reverting that puts it back.'
  static override examples = [
    '<%= config.bin %> workspace public remove "Spring sale" bundles/crm-1.1.0.tgz',
    '<%= config.bin %> workspace public remove "Spring sale" jobs/old.ts --profile riverside --env production',
  ]
  static override args = {
    workspace: workspaceArg,
    path: Args.string({ required: true, description: 'its path in the site’s folder' }),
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
    const { args, flags } = await this.parse(WorkspaceCodeRemove)
    const path = args.path.replace(/^(\.?\/)+/, '')
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const done = await site.json<{ path: string }>(
        'DELETE',
        `workspaces/${chosen?.key}/site-files?path=${encodeURIComponent(path)}`,
      )
      this.say(`  removed ${done.path}`)
      return { path: done.path }
    })
  }
}
