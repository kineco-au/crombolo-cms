import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { profileFlags } from '../../support/remote.ts'
import { describeVersion, pickVersion, withUndo } from '../../support/undo.ts'

/** A version made the page's draft, as the back office's rollback does (story 353). */
export default class ContentRollback extends BaseCommand {
  static override summary =
    "restore one of a page's versions as its draft, whole, in a language, or some properties"
  static override description = [
    'The whole page goes back, in every language, unless --culture or --property says otherwise: `content history compare <page> <version>` shows what would change. Nothing is published unless --publish says so.',
    '--culture restores that language alone (repeatable); what every language shares is left. --property restores one property (repeatable): with --culture, in those languages; without, a shared one. `@name` is the name. Each language it writes must be one you may edit.',
    'With --publish it is then published as `content publish` publishes it, approvals included.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content rollback /Home previous',
    '<%= config.bin %> content rollback /Home 1040 --culture fr-FR',
    '<%= config.bin %> content rollback /Home 1040 --property hero',
    '<%= config.bin %> content rollback /Home 1040 --property title --culture fr-FR',
    '<%= config.bin %> content rollback /Home latest-published --publish',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description:
        'the page: a path or a uuid, or a Library item as library:/…; a uuid on a hosted site',
    }),
    version: Args.string({
      required: true,
      description: 'the version: its key, `previous` or `latest-published`',
    }),
  }
  static override flags = {
    culture: Flags.string({ summary: 'restore this language alone', multiple: true }),
    property: Flags.string({
      summary: 'restore this property alone: in --culture, or a shared one',
      multiple: true,
    }),
    publish: Flags.boolean({ summary: 'publish it too, as `content publish` would' }),
    'skip-approval': Flags.boolean({
      summary: 'with --publish: publish without the approval its workflow asks for; audited',
      dependsOn: ['publish'],
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      {
        name: 'page',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      { name: 'version', type: 'string' },
      { name: 'cultures', type: 'array', description: 'the languages restored, when chosen' },
      { name: 'properties', type: 'array', description: 'the properties restored, when chosen' },
      { name: 'published', type: 'boolean' },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentRollback)
    return withUndo(flags, 'content-history', async (site) => {
      const history = await site.history(args.page)
      const entry = pickVersion(history, args.version)
      const cultures = flags.culture
      for (const culture of cultures ?? [])
        if (!history.languages.some((l) => l.culture.toLowerCase() === culture.toLowerCase()))
          throw new CliError('usage', `This site has no language ${culture}.`, {
            hint: history.languages.map((l) => `${l.culture}  ${l.name}`).join('\n'),
          })
      const properties = flags.property?.flatMap(
        (alias): Array<{ alias: string; culture: string | null }> =>
          cultures ? cultures.map((culture) => ({ alias, culture })) : [{ alias, culture: null }],
      )
      await site.rollback(history.page, entry.id, {
        publish: flags.publish,
        skipApproval: flags['skip-approval'],
        ...(properties ? { properties } : cultures ? { cultures } : {}),
      })
      const what = properties
        ? properties.map((p) => `${p.alias}${p.culture ? ` (${p.culture})` : ''}`).join(', ')
        : cultures
          ? cultures.join(', ')
          : 'all of it'
      this.say(
        `  restored ${what} of ${history.page.name} from version ${entry.id} (${describeVersion(entry)}) as its draft`,
      )
      this.say(
        flags.publish ? '  published' : '\nA draft: `crombolo content publish` takes it live.',
      )
      return {
        page: history.page,
        version: entry.id,
        ...(cultures && !properties ? { cultures } : {}),
        ...(properties ? { properties } : {}),
        published: flags.publish === true,
      }
    })
  }
}
