import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { siteFlags, whereField } from '../../support/workspace-commands.ts'
import {
  requestCall,
  type ShownWorkspaceRequest,
  workspaceRequestFields,
  workspaceRequestLines,
} from '../../support/workspace-requests.ts'

/** Takes back a change with no workspace sent for approval (story 1148). */
export default class ChangesWithdraw extends BaseCommand {
  static override summary =
    'take back a change with no workspace you sent for approval or requested'
  static override description =
    'Only whoever sent it, while it waits or once it is approved and not published. The change stays as it was, and nobody has anything more to decide.'
  static override examples = ['<%= config.bin %> changes withdraw "Spring offer"']
  static override args = { change: changeArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, changeField, ...workspaceRequestFields],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesWithdraw)
    return onChange(this, flags, args.change, 'withdraw', async (site, { key }) => {
      const withdrawn = await requestCall<ShownWorkspaceRequest>(
        site,
        'POST',
        `workspaces/${key}/withdraw`,
      )
      for (const line of workspaceRequestLines(withdrawn)) this.say(line)
      return withdrawn
    })
  }
}
