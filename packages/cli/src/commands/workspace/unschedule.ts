import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'
import { needsSchedules, requestCall, type ShownGoLive } from '../../support/workspace-requests.ts'

/** Takes a scheduled workspace's time off (story 788). */
export default class WorkspaceUnschedule extends BaseCommand {
  static override summary = "take a scheduled workspace's time off, so it does not go live"
  static override description =
    'By whoever may publish it, and any administrator. It is open to change again, or approved and waiting where it was approved.'
  static override examples = ['<%= config.bin %> workspace unschedule "Spring sale" --yes']
  static override args = { workspace: workspaceArg }
  static override flags = {
    ...siteFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'take it off, rather than only saying what would happen' }),
  }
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
      { name: 'wasAt', type: 'string', nullable: true, description: 'the time it had' },
      { name: 'unscheduled', type: 'boolean' },
      { name: 'approved', type: 'boolean', description: 'it is approved, and waits' },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceUnschedule)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      needsSchedules(site)
      const key = chosen?.key as string
      const workspace = { key, name: chosen?.name as string }
      const now = await site.json<{ goLive?: ShownGoLive; approvedAt?: string | null }>(
        'GET',
        `workspaces/${key}`,
      )
      if (!now.goLive) this.fail('conflict', `"${workspace.name}" is not scheduled.`)
      const was = { workspace, wasAt: now.goLive?.at ?? null, approved: Boolean(now.approvedAt) }
      if (flags['dry-run']) {
        this.say(`  ${workspace.name}  would not go live ${now.goLive?.at}`)
        this.changedNothing = true
        return { ...was, unscheduled: false }
      }
      if (!flags.yes)
        this.fail(
          'confirmation_required',
          `"${workspace.name}" goes live ${now.goLive?.at}: --yes takes that time off.`,
        )
      await requestCall(site, 'POST', `workspaces/${key}/unschedule`)
      this.say(`  ${workspace.name}  not scheduled${was.approved ? ': approved, and waiting' : ''}`)
      return { ...was, unscheduled: true }
    })
  }
}
