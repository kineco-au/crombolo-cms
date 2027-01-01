import { BaseCommand } from '../../base.ts'
import { sendChosen, sendFields, sendFlags } from '../../support/send-command.ts'
import { onSite, workspaceOrEnvironmentArg } from '../../support/workspace-commands.ts'
import { timeAsked } from '../../support/workspace-requests.ts'

/** Sends a workspace for approval as one request (story 664). */
export default class WorkspaceSend extends BaseCommand {
  static override summary =
    'send a workspace for approval: the last approval publishes it, unless it is held'
  static override description =
    'Every workflow covering anything in it approves it, side by side. It is checked first as one being published is, and refused naming what to settle. What it takes away is listed, for an approver to accept: --accept-lossy accepts it as you send it, which its approvers are shown, and is needed only where nobody else is asked. Once sent it is read only until it is decided, sent back or withdrawn. --at schedules it for that time once approved: all of it goes live then, and nothing before. --until unpublishes the pages it puts up again at a later time, on the same approval. --hold leaves it approved at its last approval, to be published with `workspace publish`. A workspace no workflow covers is published instead. --without-approval skips a workflow that lets you, which is recorded; with every one skipped it is published at once. --dry-run makes the same checks and sends nothing.'
  static override examples = [
    '<%= config.bin %> workspace send "Spring sale" --note "Ready for launch"',
    '<%= config.bin %> workspace send "Spring sale" --at 2027-03-01T09:00:00Z',
    '<%= config.bin %> workspace send "Spring sale" --hold',
    '<%= config.bin %> workspace send "Spring sale" --dry-run',
    '<%= config.bin %> workspace send "Spring sale" --without-approval "Editorial review"',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = sendFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: sendFields,
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'timeout', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceSend)
    const at = flags.at === undefined ? undefined : timeAsked(flags.at)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const workspace = chosen as { key: string; name: string }
      const { checked, ...sent } = await sendChosen(this, site, workspace, flags, at)
      if (checked) this.changedNothing = true
      return sent
    })
  }
}
