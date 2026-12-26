import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { dryRun } from '../../support/flags.ts'
import { kindFlags } from '../../support/kinds.ts'
import { pickMediaVersion, withMediaLibrary } from '../../support/media-library.ts'
import { profileFlags } from '../../support/remote.ts'
import { describeVersion, saidPlan } from '../../support/undo.ts'

/** An earlier version of a media item brought back, its file with it (story 846). */
export default class MediaRollback extends BaseCommand {
  static override summary =
    "restore one of a media item's versions: its file, crops, focal point, name and words"
  static override description = [
    'The whole item goes back, in every language, unless --culture says otherwise. What uses the item shows the restored file at once.',
    'A file replaced before 0.114.0 is no longer held: the item keeps the one it has, and the rest is restored.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media rollback /Gallery/hero.jpg previous',
    '<%= config.bin %> media rollback /Gallery/hero.jpg 1040 --dry-run',
    '<%= config.bin %> media rollback /Gallery/hero.jpg 1040 --culture de-DE --profile production',
  ]
  static override args = {
    item: Args.string({ required: true, description: 'the media item: a path or a uuid' }),
    version: Args.string({ required: true, description: 'the version: its key, or `previous`' }),
  }
  static override flags = {
    culture: Flags.string({
      summary: 'restore this language alone',
      helpValue: '<iso>',
      multiple: true,
      multipleNonGreedy: true,
    }),
    'dry-run': dryRun,
    ...profileFlags,
    ...kindFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'version', type: 'string' },
      {
        name: 'cultures',
        type: 'array',
        description: 'the languages it changes',
        items: { type: 'string' },
      },
      {
        name: 'notRestored',
        type: 'array',
        description:
          'values not brought back, each with its reason: `file-gone` for a file no longer held',
        items: { type: 'object' },
      },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaRollback)
    return withMediaLibrary(flags, 'media-history', async (site) => {
      const history = await site.history(args.item)
      const { key, name } = history.page
      const version = pickMediaVersion(history, args.version)
      const cultures = flags.culture ?? []
      const plan = await site.plan(key, version.id, cultures)
      for (const note of saidPlan(plan)) this.say(`  ${note}`)
      const dry = flags['dry-run'] === true
      if (dry) this.changedNothing = true
      else await site.rollback(key, version.id, cultures)
      this.say(
        `  ${dry ? 'would restore' : 'restored'} ${cultures.length > 0 ? `${cultures.join(', ')} of ` : ''}${name} from version ${version.id} (${describeVersion(version)})`,
      )
      return {
        key,
        name,
        version: version.id,
        cultures: plan.cultures,
        notRestored: plan.notRestored,
        changed: !dry,
      }
    })
  }
}
