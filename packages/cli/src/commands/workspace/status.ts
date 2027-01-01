import { BaseCommand } from '../../base.ts'
import { type ChangeSaid, stateWords } from '../../support/change-states.ts'
import { linkReader, standingWords } from '../../support/linked-workspaces.ts'
import { losingLines, withPages } from '../../support/losses.ts'
import {
  type AcceptPlan,
  goesFields,
  goesOfPlan,
  minute,
  onSite,
  type PlannedPage,
  sayGoes,
  siteFlags,
  toAcceptField,
  toAcceptOf,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'
import {
  goLiveField,
  goLiveWords,
  type ItemReview,
  reviewRow,
  reviewWords,
  type ShownGoLive,
  type ShownStanding,
  type ShownWorkspaceRequest,
  standingLines,
  untilField,
} from '../../support/workspace-requests.ts'

export default class WorkspaceStatus extends BaseCommand {
  static override summary = 'what a workspace has changed, and whether it could be published now'
  static override examples = ['<%= config.bin %> workspace status "Spring sale"']
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'changes',
        type: 'array',
        items: { type: 'object' },
        description:
          'each change: key, name, kind; once sent for approval, its workflows, mark (accepted, rejected or null), note, by, at and changedSince',
      },
      ...goesFields,
      {
        name: 'change',
        type: 'object',
        nullable: true,
        description:
          'its change: `id`, as `changes <id>` takes it, `key`, and `state`: open, scheduled, not-published, published, or undone for one that was reverted',
      },
      goLiveField,
      untilField,
      {
        name: 'release',
        type: 'object',
        nullable: true,
        description: 'the release it is in: key and name',
      },
      { name: 'conflicts', type: 'integer' },
      { name: 'findings', type: 'integer', description: 'how many things there are to accept' },
      toAcceptField,
      { name: 'notes', type: 'array', items: { type: 'string' } },
      {
        name: 'changedInMain',
        type: 'array',
        items: { type: 'object' },
        description: 'each page or file it changed that Main has changed since: kind, item, name',
      },
      {
        name: 'approvals',
        type: 'object',
        nullable: true,
        description:
          'while it waits, is approved and not published, or once sent back (story 697): state, heldBy, approvedAt, passedAt, changedInMain, and each workflow with its stages in order (state, approvedBy, after, sentBack) and its items with a mark at each stage; uncovered',
      },
      {
        name: 'linked',
        type: 'object',
        nullable: true,
        description:
          'its copy on another site: site, environment, workspace (its key there), name, toSend and toBring (the changes each side has that the other lacks), conflicts (to settle here), ended (published or discarded there, or null) and asked (whether that site answered; if not, toBring is as the last push or pull left it)',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceStatus)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const key = chosen?.key as string
      const { goLive, until, release, change } = await site.json<{
        goLive?: ShownGoLive
        until?: string
        release?: { key: string; name: string }
        change?: ChangeSaid
      }>('GET', `workspaces/${key}`)
      if (change) this.say(`  change ${change.id}  ${stateWords(change)}`)
      if (release) this.say(`  in release ${release.name}`)
      if (goLive) this.say(`  ${goLiveWords(goLive)}`)
      if (until) this.say(`  unpublished again ${minute(until)}`)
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
      const plan = await site.json<
        AcceptPlan & {
          pages?: PlannedPage[]
          conflicts: unknown[]
          linked?: unknown[]
          notes?: Array<{ says: string }>
        }
      >('GET', `workspaces/${key}/publish`)
      const toAccept = await withPages(site, `workspaces/${key}`, toAcceptOf(plan))
      const notes = (plan.notes ?? []).map((n) => n.says)
      // Story 667: what the reviews left on each change, once it was sent.
      const marks = await site
        .json<{ review?: { items: ItemReview[] } | null }>('GET', `workspaces/${key}/marks`)
        .catch(() => ({ review: null }))
      const reviewed = new Map((marks.review?.items ?? []).map((r) => [r.key, reviewRow(r)]))
      for (const c of items) {
        const r = reviewed.get(c.key)
        this.say(`  ${c.kind.padEnd(8)} ${c.name}${r ? `  ${reviewWords(r)}` : ''}`)
      }
      const goes = goesOfPlan(plan.pages ?? [])
      sayGoes(this, goes)
      this.say(`  ${plan.conflicts.length} conflict(s), ${toAccept.length} to accept`)
      for (const { says, losing } of toAccept) {
        this.say(`  accept  ${says}`)
        for (const line of losingLines(losing, '    ')) this.say(line)
      }
      for (const says of notes) this.say(`  note  ${says}`)
      for (const c of changedInMain) this.say(`  Changed in Main  ${c.name}`)
      // Story 697: where its approvals stand, while it waits or is approved, or once it is sent back.
      const asked = await site
        .json<{
          request: (ShownWorkspaceRequest & { standing?: ShownStanding }) | null
          past: Array<ShownWorkspaceRequest & { standing?: ShownStanding }>
        }>('GET', `workspaces/${key}/request`)
        .catch(() => ({ request: null, past: [] }))
      const shown = asked.request ?? asked.past.find((r) => r.standing)
      const standing = shown?.standing
      if (shown && standing) for (const line of standingLines(shown, standing)) this.say(line)
      // Story 730: its copy on another site, asked there where a profile reaches it.
      const reader = linkReader(site)
      const linked = await reader.standing(key).finally(() => reader.close())
      if (linked) this.say(`  Linked to ${standingWords(linked)}`)
      if (plan.conflicts.length > 0 || (plan.linked ?? []).length > 0)
        this.outcome = 'conflicts_found'
      return {
        changes: items.map((c) => {
          const r = reviewed.get(c.key)
          return r ? { ...c, ...r } : c
        }),
        ...goes,
        change: change ?? null,
        goLive: goLive ?? null,
        until: until ?? null,
        release: release ?? null,
        conflicts: plan.conflicts.length,
        findings: toAccept.length,
        toAccept,
        notes,
        changedInMain,
        linked,
        approvals:
          shown && standing
            ? {
                state: shown.state,
                heldBy: shown.heldBy ?? null,
                approvedAt: shown.approvedAt ?? null,
                passedAt: shown.passedAt ?? null,
                changedInMain: shown.changedInMain ?? [],
                ...standing,
              }
            : null,
      }
    })
  }
}
