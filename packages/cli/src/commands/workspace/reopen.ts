import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  onSite,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'
import {
  needsHolds,
  requestCall,
  type ShownWorkspaceRequest,
  workspaceRequestFields,
  workspaceRequestLines,
} from '../../support/workspace-requests.ts'

/** Opens an approved workspace to change again (story 787). */
export default class WorkspaceReopen extends BaseCommand {
  static override summary = 'open an approved workspace to change it: it will need approval again'
  static override description =
    'For one that is approved and not published, by anyone working in it. Every approval it has is taken away, so it is sent again before it is published.'
  static override examples = ['<%= config.bin %> workspace reopen "Spring sale" --yes']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = {
    ...siteFlags,
    yes: Flags.boolean({ summary: 'open it, rather than only saying what would happen' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [whereField, ...workspaceRequestFields],
    errors: [
      'usage',
      'auth',
      'not_found',
      'conflict',
      'refused',
      'unavailable',
      'confirmation_required',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceReopen)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      needsHolds(site)
      if (!flags.yes)
        this.fail(
          'confirmation_required',
          `"${chosen?.name}" will need approval again: --yes opens it to change.`,
        )
      const opened = await requestCall<ShownWorkspaceRequest>(
        site,
        'POST',
        `workspaces/${chosen?.key}/reopen`,
      )
      for (const line of workspaceRequestLines(opened)) this.say(line)
      return opened
    })
  }
}
