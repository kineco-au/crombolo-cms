import { BaseCommand } from '../../base.ts'
import { takeTimeOff, unscheduleFields, unscheduleFlags } from '../../support/publish-command.ts'
import { onSite, whereField, workspaceOrEnvironmentArg } from '../../support/workspace-commands.ts'

/** Takes a scheduled workspace's time off (story 788). */
export default class WorkspaceUnschedule extends BaseCommand {
  static override summary = "take a scheduled workspace's time off, so it does not go live"
  static override description =
    'By whoever may publish it, and any administrator. It is open to change again, or approved and waiting where it was approved.'
  static override examples = ['<%= config.bin %> workspace unschedule "Spring sale" --yes']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = unscheduleFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      {
        name: 'workspace',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      ...unscheduleFields,
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceUnschedule)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const workspace = { key: chosen?.key as string, name: chosen?.name as string }
      const done = await takeTimeOff(this, site, workspace, flags)
      if (!done.unscheduled) this.changedNothing = true
      return { workspace, ...done }
    })
  }
}
