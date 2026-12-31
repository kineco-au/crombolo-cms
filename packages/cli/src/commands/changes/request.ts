import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { requestChosen, requestFields, requestFlags } from '../../support/publish-requests.ts'

/** Asks the groups that may to publish a change with no workspace (story 1138). */
export default class ChangesRequest extends BaseCommand {
  static override summary =
    'ask the people who may to publish a change with no workspace you may not publish yourself'
  static override description =
    'As `workspace request`, but it is shared with nobody. A change from another site is applied or rejected, not requested.'
  static override examples = [
    '<%= config.bin %> changes request "Spring offer" --note "Ready for launch"',
    '<%= config.bin %> changes request "Spring offer" --notify "Web team"',
    '<%= config.bin %> changes request "Spring offer" --dry-run',
  ]
  static override args = { change: changeArg }
  static override flags = requestFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [changeField, ...requestFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesRequest)
    return onChange(this, flags, args.change, 'request', async (site, change) => {
      const asked = await requestChosen(this, site, change, flags)
      if (!asked.requested) this.changedNothing = true
      return asked
    })
  }
}
