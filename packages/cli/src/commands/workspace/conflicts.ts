import { BaseCommand } from '../../base.ts'
import { orChange, WORKSPACE_OR_CHANGE } from '../../support/change-commands.ts'
import { onSite, orEnvironment, siteFlags, whereField } from '../../support/workspace-commands.ts'

export default class WorkspaceConflicts extends BaseCommand {
  static override summary =
    'each conflict, by part: the base, mine and theirs, and the change that made theirs, or the site it is linked to'
  static override examples = ['<%= config.bin %> workspace conflicts "Spring sale" -o json']
  static override args = {
    workspace: orEnvironment(WORKSPACE_OR_CHANGE),
  }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [whereField, { name: 'items', type: 'array', items: { type: 'object' } }],
    outcomes: ['conflicts_found'],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceConflicts)
    return onSite(
      this,
      flags,
      args.workspace,
      async (site, chosen) => {
        const { items } = await site.json<{
          items: Array<{
            item: string
            /** Names what it was shown with, for `resolve` to carry. */
            against?: string
            name: string
            other: { name: string | null; by: string | null } | null
            /** Story 730: the other site, for a conflict with the workspace it is linked to. */
            site?: string
          }>
        }>('GET', `workspaces/${chosen?.key}/conflicts`)
        if (items.length === 0) this.say('  No conflicts.')
        for (const c of items)
          this.say(
            `  ${c.item}${c.against ? `@${c.against}` : ''}  (${c.name})${c.site ? `  with ${c.site}` : c.other ? `  theirs by ${c.other.by ?? 'someone'}, "${c.other.name ?? 'a change'}"` : ''}`,
          )
        if (items.length > 0) this.outcome = 'conflicts_found'
        return { items }
      },
      orChange,
    )
  }
}
