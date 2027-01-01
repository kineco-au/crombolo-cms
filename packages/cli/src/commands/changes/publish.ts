import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import {
  publishChosen,
  publishFields,
  publishFlags,
  publishTime,
} from '../../support/publish-command.ts'
import { needsSchedules } from '../../support/workspace-requests.ts'

/** Publishes a change that has no workspace (story 1148). */
export default class ChangesPublish extends BaseCommand {
  static override summary =
    'publish a change with no workspace: a dry run says what it would do and runs the checks'
  static override description =
    'By whoever made it, an administrator, or anyone who may do everything it does. A change from another site is applied by it. --at schedules it: all of it goes live then, and nothing before. Given again, it is the new time. --until unpublishes the pages it puts up again at a later time.'
  static override examples = [
    '<%= config.bin %> changes publish 6f1c… --dry-run',
    '<%= config.bin %> changes publish "Spring offer" --yes',
    '<%= config.bin %> changes publish "Spring offer" --at 2027-03-01T09:00:00Z --yes',
    '<%= config.bin %> changes publish "Recall notice" --without-approval --reason "Product recall" --yes',
  ]
  static override args = { change: changeArg }
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [changeField, ...publishFields],
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: [
      'usage',
      'auth',
      'not_found',
      'refused',
      'conflict',
      'confirmation_required',
      'timeout',
      'unavailable',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesPublish)
    const at = publishTime(flags.at)
    return onChange(this, flags, args.change, 'publish', async (site, { key }) => {
      if (at && at !== 'now') needsSchedules(site)
      const { outcome, changedNothing, ...published } = await publishChosen(
        this,
        site,
        [key],
        flags,
        at,
      )
      if (outcome) this.outcome = outcome
      if (changedNothing) this.changedNothing = true
      return published
    })
  }
}
