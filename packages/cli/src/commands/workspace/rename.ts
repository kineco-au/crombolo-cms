import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

export default class WorkspaceRename extends BaseCommand {
  static override summary = 'give a workspace a new name, as its owner does in the back office'
  static override examples = [
    '<%= config.bin %> workspace rename "Spring sale" "Spring sale 2"',
    '<%= config.bin %> workspace rename "Spring sale" "Spring sale 2" --profile riverside --env production',
  ]
  static override args = {
    workspace: workspaceArg,
    name: Args.string({ required: true, description: 'its new name' }),
  }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'was', type: 'string' },
    ],
    errors: ['usage', 'auth', 'refused', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceRename)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const was = chosen?.name ?? args.workspace
      const renamed = await site.json<{ key: string; name: string }>(
        'PATCH',
        `workspaces/${chosen?.key}`,
        { name: args.name },
      )
      this.say(`  renamed "${was}" to "${renamed.name}"`)
      return { key: renamed.key, name: renamed.name, was }
    })
  }
}
