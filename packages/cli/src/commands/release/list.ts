import { BaseCommand } from '../../base.ts'
import {
  needsReleases,
  releaseFlags,
  releaseWords,
  type ShownRelease,
} from '../../support/releases.ts'
import { onSite, whereField } from '../../support/workspace-commands.ts'

export default class ReleaseList extends BaseCommand {
  static override summary = 'the releases there are, and those published last'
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
        description: 'each not published yet, as `release show` gives it',
      },
      { name: 'published', type: 'array', items: { type: 'object' } },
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
      if (items.length + published.length === 0) this.say('  no releases')
      for (const one of [...items, ...published]) this.say(`  ${one.name}  ${releaseWords(one)}`)
      return { releases: items, published }
    })
  }
}
