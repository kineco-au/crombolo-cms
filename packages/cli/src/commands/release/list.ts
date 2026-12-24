import { BaseCommand } from '../../base.ts'
import {
  comingUp,
  needsReleases,
  type PublishedAlone,
  releaseFlags,
  releaseWords,
  type ShownRelease,
  whose,
} from '../../support/releases.ts'
import { minute, onSite, whereField } from '../../support/workspace-commands.ts'
import { goLiveWords, type ShownGoLive } from '../../support/workspace-requests.ts'

export default class ReleaseList extends BaseCommand {
  static override summary =
    'what is coming up, releases and workspaces scheduled on their own, and what was published last'
  static override examples = ['<%= config.bin %> release list']
  static override flags = releaseFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'releases',
        type: 'array',
        items: { type: 'object' },
        description:
          'each not published yet, as `release show` gives it: first what can’t be, or was not, published, then soonest first, then those not scheduled',
      },
      { name: 'published', type: 'array', items: { type: 'object' } },
      {
        name: 'scheduled',
        type: 'array',
        items: { type: 'object' },
        description:
          'each workspace scheduled on its own, in the same order: owner, changes, state and goLive, with its key and name only where you may open it',
      },
      {
        name: 'publishedWorkspaces',
        type: 'array',
        items: { type: 'object' },
        description:
          'each workspace published at its time on its own, newest first: owner, changes, publishedAt and publishedBy, with its key and name only where you may open it',
      },
    ],
    errors: ['usage', 'auth', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(ReleaseList)
    return onSite(this, flags, undefined, async (site) => {
      needsReleases(site)
      const { items, published } = await site.json<{
        items: ShownRelease[]
        published: ShownRelease[]
      }>('GET', 'releases')
      const coming = await comingUp(site)
      const last = await site.json<{ items: PublishedAlone[] }>(
        'GET',
        'releases/published?take=100',
      )
      const place = (one: ShownRelease) => {
        const at = coming.findIndex((row) => row.key === one.key)
        return at < 0 ? coming.length : at
      }
      const releases = items.toSorted((a, b) => place(a) - place(b))
      const scheduled = coming.filter((row) => row.kind === 'workspace')
      const publishedWorkspaces = last.items.filter((row) => row.kind === 'workspace')
      if (coming.length + published.length + publishedWorkspaces.length === 0)
        this.say('  no releases')
      for (const row of coming) {
        const release = releases.find((r) => r.key === row.key)
        if (release) this.say(`  ${release.name}  ${releaseWords(release)}`)
        else if (row.goLive)
          this.say(
            `  ${whose(row)}  workspace, ${goLiveWords({ ...row.goLive, state: row.state as ShownGoLive['state'] })}`,
          )
      }
      for (const row of last.items)
        this.say(
          `  ${whose(row)}  ${row.kind === 'workspace' ? 'workspace, ' : ''}published ${minute(row.publishedAt)}${row.publishedBy ? ` by ${row.publishedBy.name}` : ''}`,
        )
      return { releases, published, scheduled, publishedWorkspaces }
    })
  }
}
