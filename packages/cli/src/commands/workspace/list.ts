import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { type ChangeSaid, stateWords } from '../../support/change-states.ts'
import { type LinkedStanding, linkReader, standingWords } from '../../support/linked-workspaces.ts'
import { comingUp, othersScheduled } from '../../support/releases.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'
import { byTime, goLiveWords, type ShownGoLive } from '../../support/workspace-requests.ts'

/** What one that changes a page does to it, whose it is and how it stands. */
interface Touching {
  owner: string
  does: string
  state: ChangeSaid['state']
  goLive?: { at: string }
  at: string
}

/** Story 1148: a change with no workspace that changes a page, its name only for who may act on it. */
interface ChangeTouching extends Touching {
  mine: boolean
  change?: { key: string; name: string }
}

export default class WorkspaceList extends BaseCommand {
  static override summary = 'the workspaces you may use there, newest first'
  static override examples = [
    '<%= config.bin %> workspace list',
    '<%= config.bin %> workspace list --all',
    '<%= config.bin %> workspace list --scheduled',
    '<%= config.bin %> workspace list --page /Home/Visit',
  ]
  static override flags = {
    ...siteFlags,
    all: Flags.boolean({ summary: 'every one, for an administrator', exclusive: ['page'] }),
    scheduled: Flags.boolean({
      summary: 'only those with a time: what can’t be, or was not, published, then soonest first',
      exclusive: ['page'],
    }),
    page: Flags.string({
      summary:
        'only those that change this page, by its key or path (/Home/Visit): yours, and who else is changing it',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description:
          'each workspace: `sent` while it is read only for approval, `approvedAt` since when it is approved and not published, `goLive` when it is scheduled (at, by, state and reason), `release` when it is in one, `change` its change (id, key and state); one linked to its copy on another site has `linked`, as `workspace status` says it',
      },
      {
        name: 'mine',
        type: 'array',
        items: { type: 'object' },
        description:
          'with --page: your workspaces that change it, yours first, each `workspace`, `owned`, `does`, what it does to the page, `state`, `goLive.at` when it has a time, and `at`, when it last changed the page',
      },
      {
        name: 'others',
        type: 'array',
        items: { type: 'object' },
        description:
          'with --page: who else changes it, each `owner`, `does`, `state`, `goLive.at` and `at`, with `workspace` only where you may open it; with --scheduled: the scheduled ones you may not open, each `owner`, `changes`, `goLive`, and `release` when it is in one',
      },
      {
        name: 'changes',
        type: 'array',
        items: { type: 'object' },
        description:
          'with --page: the changes with no workspace that change it, each `owner`, `mine`, `does`, `state` and `goLive.at` when it has a time, with `change` only where you may publish it',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(WorkspaceList)
    if (flags.page !== undefined) return this.#changing(flags, flags.page)
    return onSite(this, flags, undefined, async (site) => {
      const { items: found } = await site.json<{
        items: Array<{
          key: string
          changeOnly?: boolean
          name: string
          state: string
          updatedAt: string | null
          conflicts?: number
          sent?: boolean
          requested?: boolean
          approvedAt?: string | null
          linked?: unknown
          goLive?: ShownGoLive
          release?: { key: string; name: string }
        }>
      }>('GET', `workspaces${flags.all ? '?all=true' : ''}`)
      // Story 1148: a change with no workspace is among the changes.
      const all = found.filter((w) => !w.changeOnly).map(({ changeOnly: _, ...w }) => w)
      const items = flags.scheduled
        ? all
            .filter((w) => w.goLive)
            .sort((a, b) => byTime(a.goLive as ShownGoLive, b.goLive as ShownGoLive))
        : all
      // Story 791: one on an earlier release says nothing of those the person may not open.
      const others =
        flags.scheduled && site.offers('releases') ? othersScheduled(await comingUp(site)) : []
      // Story 730: each linked one's copy on another site, asked there where a profile reaches it.
      const reader = linkReader(site)
      const links = new Map<string, LinkedStanding>()
      try {
        for (const w of items.filter((one) => one.linked)) {
          const standing = await reader.standing(w.key)
          if (standing) links.set(w.key, standing)
        }
      } finally {
        await reader.close()
      }
      if (items.length + others.length === 0)
        this.say(flags.scheduled ? '  No workspace is scheduled.' : '  No workspaces.')
      for (const w of items) {
        const link = links.get(w.key)
        // Story 787: approved and waiting to be merged, since when; or waiting for approval.
        const sent = w.goLive
          ? `  ${goLiveWords(w.goLive)}`
          : w.approvedAt
            ? `  approved since ${w.approvedAt.slice(0, 16).replace('T', ' ')}`
            : w.sent
              ? `  ${w.requested ? 'requested' : 'waiting for approval'}`
              : ''
        this.say(
          `  ${w.name.padEnd(32)} ${w.state.padEnd(7)} ${(w.updatedAt ?? '').slice(0, 16)}${sent}${w.release ? `  in release ${w.release.name}` : ''}${w.conflicts ? `  ${w.conflicts} in conflict` : ''}${link ? `  linked to ${standingWords(link)}` : ''}`,
        )
      }
      for (const one of others)
        this.say(
          `  ${`${one.owner}’s workspace`.padEnd(32)} ${goLiveWords(one.goLive)}${one.release ? `  in release ${one.release.name}` : ''}`,
        )
      return {
        ...(flags.scheduled ? { others } : {}),
        items: items.map(({ linked: _, ...w }) => {
          const link = links.get(w.key)
          return link ? { ...w, linked: link } : w
        }),
      }
    })
  }

  /** Story 784: the workspaces that change one page, the person's own and other people's. */
  async #changing(flags: { profile?: string; env?: string }, page: string) {
    const route = page
      .split('/')
      .filter(Boolean)
      .map((part) => encodeURIComponent(part))
      .join('/')
    return onSite(this, flags, undefined, async (site) => {
      const {
        items,
        mine,
        changes = [],
      } = await site.json<{
        items: Array<Touching & { workspace?: { key: string; name: string } }>
        mine: Array<Touching & { workspace: { key: string; name: string }; owned: boolean }>
        changes?: ChangeTouching[]
      }>('GET', `workspaces/touched/${route}`)
      const when = (at: string) => at.slice(0, 16).replace('T', ' ')
      const does = (d: Touching) => `${d.does ?? ''}${d.goLive ? `, ${stateWords(d)}` : ''}`
      if (mine.length + items.length + changes.length === 0)
        this.say('  No workspace changes this page.')
      for (const d of mine)
        this.say(
          `  ${d.workspace.name.padEnd(32)} ${(d.owned ? 'yours' : 'shared with you').padEnd(24)} ${when(d.at)}  ${does(d)}`,
        )
      for (const d of items)
        this.say(
          `  ${(d.workspace?.name ?? 'a workspace').padEnd(32)} ${d.owner.padEnd(24)} ${when(d.at)}  ${does(d)}`,
        )
      for (const c of changes)
        this.say(
          `  ${(c.change?.name ?? 'a change').padEnd(32)} ${(c.mine ? 'yours' : c.owner).padEnd(24)} ${does(c)}`,
        )
      return { mine, others: items, changes }
    })
  }
}
