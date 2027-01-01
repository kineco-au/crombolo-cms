import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { sendChosen, sendFields, sendFlags } from '../../support/send-command.ts'
import { timeAsked } from '../../support/workspace-requests.ts'

/** Sends a change that has no workspace for approval (story 1148). */
export default class ChangesSend extends BaseCommand {
  static override summary =
    'send a change with no workspace for approval: the last approval publishes it, unless it is held'
  static override description =
    'As `workspace send`: every workflow covering anything in it approves it. --at schedules it for that time once approved, and --hold leaves it approved, to be published with `changes publish`.'
  static override examples = [
    '<%= config.bin %> changes send "Spring offer" --note "Ready for launch"',
    '<%= config.bin %> changes send "Spring offer" --at 2027-03-01T09:00:00Z',
    '<%= config.bin %> changes send "Spring offer" --dry-run',
  ]
  static override args = { change: changeArg }
  static override flags = sendFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [changeField, ...sendFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'timeout', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesSend)
    const at = flags.at === undefined ? undefined : timeAsked(flags.at)
    return onChange(this, flags, args.change, 'send', async (site, change) => {
      const { checked, ...sent } = await sendChosen(this, site, change, flags, at)
      if (checked) this.changedNothing = true
      return sent
    })
  }
}
