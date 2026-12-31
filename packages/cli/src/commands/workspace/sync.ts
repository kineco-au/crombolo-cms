import { BaseCommand } from '../../base.ts'
import {
  onSite,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'

/** The files an update left in conflict, by path, as the site lists them. */
export const conflictPaths = (conflicts: ReadonlyArray<{ path: string }> = []): string[] =>
  conflicts.map((conflict) => conflict.path)

export default class WorkspaceSync extends BaseCommand {
  static override summary =
    'bring Main’s latest into a workspace: what merges is merged, the rest is a conflict'
  static override examples = ['<%= config.bin %> workspace sync "Spring sale"']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'conflicts', type: 'array', items: { type: 'string' } }],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceSync)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const done = await site.json<{ conflicts?: Array<{ path: string }> }>(
        'POST',
        `workspaces/${chosen?.key}/update`,
        {},
      )
      const conflicts = conflictPaths(done.conflicts)
      this.say(
        conflicts.length > 0
          ? `  brought in; ${conflicts.length} conflict(s) to resolve`
          : '  brought in: nothing in conflict',
      )
      for (const path of conflicts) this.say(`    ${path}`)
      if (conflicts.length > 0) this.outcome = 'conflicts_found'
      return { conflicts }
    })
  }
}
