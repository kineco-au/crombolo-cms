import { refusePublishThere } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { heldIn, workspaceField, workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { describeVersion, pickVersion, saidPlan, withUndo } from '../../support/undo.ts'

/** A version made the page's draft, as the back office's rollback does (story 353). */
export default class ContentRollback extends BaseCommand {
  static override summary =
    "restore one of a page's versions as its draft, whole, in a language, or some properties"
  static override description = [
    'The whole page goes back, in every language, unless --culture or --property says otherwise: `content history compare <page> <version>` shows what would change. Nothing is published unless --publish says so.',
    '--culture restores that language alone (repeatable); what every language shares is left. --property restores one property (repeatable): with --culture, in those languages; without, a shared one. `@name` is the name. Each language it writes must be one you may edit.',
    'Where the page type has changed since, it first says what is emptied, replaced or kept, and what cannot be brought back; --dry-run stops there.',
    'With --publish it is then published as `content publish` publishes it, approvals included.',
    'A page or Library item a workflow covers is rolled back in a workspace: --workspace names it, opened if there is none, and the site stays as it is until that is published. There the versions are Main’s and the workspace’s own, and the rollback is the workspace’s newest version.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content rollback /Home previous',
    '<%= config.bin %> content rollback /Home 1040 --dry-run',
    '<%= config.bin %> content rollback /Home 1040 --culture fr-FR',
    '<%= config.bin %> content rollback /Home 1040 --property hero',
    '<%= config.bin %> content rollback /Home 1040 --property title --culture fr-FR',
    '<%= config.bin %> content rollback /Home latest-published --publish',
    '<%= config.bin %> content rollback /Policies/Terms 1040 --workspace "Undo terms"',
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
    accept: acceptFlag,
    culture: Flags.string({ summary: 'restore this language alone', multiple: true }),
    property: Flags.string({
      summary: 'restore this property alone: in --culture, or a shared one',
      multiple: true,
    }),
    'dry-run': Flags.boolean({
      summary: 'say what it would do, and change nothing',
      exclusive: ['publish'],
    }),
    publish: Flags.boolean({ summary: 'publish it too, as `content publish` would' }),
    workspace: workspaceFlag,
    // Story 672: retired; a page a workflow covers is not rolled back in Main.
    'skip-approval': Flags.boolean({ summary: 'retired' }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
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
      { name: 'dryRun', type: 'boolean' },
      workspaceField,
      {
        name: 'kept',
        type: 'array',
        nullable: true,
        description: 'properties added since, left as they are; null where the site cannot say',
      },
      {
        name: 'emptied',
        type: 'array',
        nullable: true,
        description: 'properties empty in the version, holding something now',
      },
      {
        name: 'replaced',
        type: 'array',
        nullable: true,
        description: 'text of one language replaced with what all languages shared then',
      },
      {
        name: 'notRestored',
        type: 'array',
        nullable: true,
        description: 'values not brought back, each with its reason',
      },
      {
        name: 'refused',
        type: 'array',
        nullable: true,
        description: 'blocks the next save would refuse, each with its problems',
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentRollback)
    if (flags['skip-approval']) this.fail('usage', '--skip-approval is retired.')
    refusePublishThere(flags, flags.publish)
    const inWorkspace = flags.workspace ? { named: flags.workspace, reading: false } : undefined
    return withUndo(
      flags,
      'content-history',
      async (site) => {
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
        const scope = properties ? { properties } : cultures ? { cultures } : {}
        const plan = await site.plan(history.page, entry.id, scope)
        const notes = plan ? saidPlan(plan) : ['this site is too old to list what else changes']
        for (const note of notes) this.say(`  ${note}`)
        const dryRun = flags['dry-run'] === true
        if (dryRun) this.changedNothing = true
        const { name = history.page.name, warnings = [] } = dryRun
          ? {}
          : await site.rollback(history.page, entry.id, {
              publish: flags.publish,
              skipApproval: false,
              ...scope,
            })
        const what = properties
          ? properties.map((p) => `${p.alias}${p.culture ? ` (${p.culture})` : ''}`).join(', ')
          : cultures
            ? cultures.join(', ')
            : 'all of it'
        this.say(
          `  ${dryRun ? 'would restore' : 'restored'} ${what} of ${history.page.name} from version ${entry.id} (${describeVersion(entry)})${site.workspace ? '' : ' as its draft'}`,
        )
        for (const warning of warnings) this.say(`  ${warning}`)
        if (!dryRun && site.workspace) this.say(heldIn(site.workspace))
        else if (!dryRun)
          this.say(
            flags.publish ? '  published' : '\nA draft: `crombolo content publish` takes it live.',
          )
        return {
          page: { ...history.page, name },
          version: entry.id,
          workspace: site.workspace?.name ?? null,
          ...(cultures && !properties ? { cultures } : {}),
          ...(properties ? { properties } : {}),
          published: flags.publish === true,
          dryRun,
          kept: plan?.kept ?? null,
          emptied: plan?.emptied ?? null,
          replaced: plan?.replaced ?? null,
          notRestored: plan?.notRestored ?? null,
          refused: plan?.refused ?? null,
        }
      },
      inWorkspace,
    )
  }
}
