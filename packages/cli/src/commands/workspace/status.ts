import { BaseCommand } from '../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

export default class WorkspaceStatus extends BaseCommand {
  static override summary = 'what a workspace has changed, and whether it would merge now'
  static override examples = ['<%= config.bin %> workspace status "Spring sale"']
  static override args = { workspace: workspaceArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'changes', type: 'array', items: { type: 'object' } },
      { name: 'conflicts', type: 'integer' },
      { name: 'findings', type: 'integer' },
      { name: 'notes', type: 'array', items: { type: 'string' } },
      {
        name: 'changedInMain',
        type: 'array',
        items: { type: 'object' },
        description: 'each page or file it changed that Main has changed since: kind, item, name',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceStatus)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const key = chosen?.key as string
      const { items } = await site.json<{
        items: Array<{ key: string; name: string; kind: string; changedInMain?: boolean }>
      }>('GET', `workspaces/${key}/changes`)
      const files = await site
        .json<{ changes?: Array<{ path: string; name?: string; changedInMain?: boolean }> }>(
          'GET',
          `workspaces/${key}/files`,
        )
        .catch(() => ({ changes: [] }))
      // Story 679: what Main changed since the workspace's copy of it began.
      const changedInMain = [
        ...items
          .filter((c) => c.changedInMain)
          .map((c) => ({ kind: 'page', item: c.key, name: c.name })),
        ...(files.changes ?? [])
          .filter((f) => f.changedInMain)
          .map((f) => ({ kind: 'file', item: f.path, name: f.name ?? f.path })),
      ]
      const plan = await site.json<{
        conflicts: unknown[]
        findings: unknown[]
        notes?: Array<{ says: string }>
      }>('GET', `workspaces/${key}/merge`)
      const notes = (plan.notes ?? []).map((n) => n.says)
      for (const c of items) this.say(`  ${c.kind.padEnd(8)} ${c.name}`)
      this.say(`  ${plan.conflicts.length} conflict(s), ${plan.findings.length} to accept`)
      for (const says of notes) this.say(`  note  ${says}`)
      for (const c of changedInMain) this.say(`  Changed in Main  ${c.name}`)
      if (plan.conflicts.length > 0) this.outcome = 'conflicts_found'
      return {
        changes: items,
        conflicts: plan.conflicts.length,
        findings: plan.findings.length,
        notes,
        changedInMain,
      }
    })
  }
}
