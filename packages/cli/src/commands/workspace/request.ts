import { BaseCommand } from '../../base.ts'
import { requestChosen, requestFields, requestFlags } from '../../support/publish-requests.ts'
import { onSite, workspaceOrEnvironmentArg } from '../../support/workspace-commands.ts'

/** Asks the groups that may to publish a workspace (story 1138). */
export default class WorkspaceRequest extends BaseCommand {
  static override summary =
    'ask the people who may to publish a workspace you may not publish yourself'
  static override description =
    'Each person in the groups asked has it in their Inbox, and the workspace is shared with those groups from then on. It takes no change until one of them publishes it or sends it back, or you withdraw it. Without --notify it asks every group that may publish all of it, but those you left out last time. One a workflow covers is sent for approval instead.'
  static override examples = [
    '<%= config.bin %> workspace request "Spring sale" --note "Ready for launch"',
    '<%= config.bin %> workspace request "Spring sale" --notify "Editors in chief" --notify "Web team"',
    '<%= config.bin %> workspace request "Spring sale" --at 2027-03-01T09:00:00Z',
    '<%= config.bin %> workspace request "Spring sale" --dry-run',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = requestFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: requestFields,
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceRequest)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const asked = await requestChosen(this, site, chosen as { key: string; name: string }, flags)
      if (!asked.requested) this.changedNothing = true
      return asked
    })
  }
}
