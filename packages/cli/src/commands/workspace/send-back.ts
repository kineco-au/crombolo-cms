import { BaseCommand } from '../../base.ts'
import { noteFlag, sendBackRequested, sentBackFields } from '../../support/publish-requests.ts'
import { onSite, siteFlags, workspaceOrEnvironmentArg } from '../../support/workspace-commands.ts'

/** Sends back a workspace someone asked to have published (story 1138). */
export default class WorkspaceSendBack extends BaseCommand {
  static override summary = 'send back a workspace someone requested to have published'
  static override description =
    'By anyone who may publish all of it. The workspace opens again as it was, and whoever requested it is told, with the note. One sent for approval is sent back with `approvals send-back`.'
  static override examples = [
    '<%= config.bin %> workspace send-back "Spring sale" --note "The price is wrong"',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = { ...siteFlags, note: noteFlag }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: sentBackFields,
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceSendBack)
    return onSite(this, flags, args.workspace, async (site, chosen) =>
      sendBackRequested(this, site, chosen as { key: string; name: string }, flags.note),
    )
  }
}
