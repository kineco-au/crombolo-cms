import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { takeTimeOff, unscheduleFields, unscheduleFlags } from '../../support/publish-command.ts'
import { whereField } from '../../support/workspace-commands.ts'

/** Takes the time off a change that has no workspace (story 1148). */
export default class ChangesUnschedule extends BaseCommand {
  static override summary =
    'take the time off a scheduled change with no workspace, so it does not go live'
  static override examples = ['<%= config.bin %> changes unschedule "Spring offer" --yes']
  static override args = { change: changeArg }
  static override flags = unscheduleFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [whereField, changeField, ...unscheduleFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesUnschedule)
    return onChange(this, flags, args.change, 'unschedule', async (site, change) => {
      const done = await takeTimeOff(this, site, change, flags)
      if (!done.unscheduled) this.changedNothing = true
      return done
    })
  }
}
