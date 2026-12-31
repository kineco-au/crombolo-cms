import { BaseCommand } from '../../base.ts'
import {
  onSite,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'
import {
  requestCall,
  type ShownWorkspaceRequest,
  workspaceRequestFields,
  workspaceRequestLines,
} from '../../support/workspace-requests.ts'

/** Takes back a workspace sent for approval (story 664). */
export default class WorkspaceWithdraw extends BaseCommand {
  static override summary =
    'take back a workspace you sent for approval or requested, to change it again'
  static override description =
    'Only whoever sent it, while it waits or once it is approved and not published. The workspace opens again as it was, and nobody has anything more to decide.'
  static override examples = ['<%= config.bin %> workspace withdraw "Spring sale"']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...workspaceRequestFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceWithdraw)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const withdrawn = await requestCall<ShownWorkspaceRequest>(
        site,
        'POST',
        `workspaces/${chosen?.key}/withdraw`,
      )
      for (const line of workspaceRequestLines(withdrawn)) this.say(line)
      return withdrawn
    })
  }
}
