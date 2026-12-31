import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { cultureFlag, withMediaLibrary } from '../../../support/media-library.ts'
import { profileFlags } from '../../../support/remote.ts'
import { ago, describeVersion, saidChanges } from '../../../support/undo.ts'

/** A media item's versions, newest first (story 846). */
export default class MediaHistoryCommand extends BaseCommand {
  static override summary =
    "a media item's versions, newest first: when, who, what each changed, and its file"
  static override description = [
    'Each version is named by its key, which `media history compare`, `media rollback` and `media history delete` take; `previous` names the one before the current.',
    'A version keeps its file until the version is deleted or cleaned up. One replaced before 0.114.0 is marked as no longer kept.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media history /Gallery/hero.jpg',
    '<%= config.bin %> media history /Gallery/hero.jpg --culture de-DE',
    '<%= config.bin %> media history /Gallery/hero.jpg --profile production -o json',
  ]
  static override args = {
    item: Args.string({ required: true, description: 'the media item: a path or a uuid' }),
  }
  static override flags = {
    culture: cultureFlag('follow one language'),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'page',
        type: 'object',
        description: 'the item',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'kind', type: 'string', enum: ['media'] },
        ],
      },
      { name: 'varies', type: 'boolean', description: 'whether it varies by language' },
      { name: 'languages', type: 'array', items: { type: 'object' } },
      {
        name: 'versions',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'date', type: 'string' },
            { name: 'kind', type: 'string', enum: ['save', 'publish', 'rollback', 'migrate'] },
            {
              name: 'by',
              type: 'object',
              nullable: true,
              description: 'null for the command line or the site itself',
            },
            { name: 'draft', type: 'boolean', description: 'the current version' },
            {
              name: 'changes',
              type: 'array',
              description:
                'what it changed from the version before it; `@name`, `@crops` and `@focalPoint` beside its properties',
              items: {
                type: 'object',
                fields: [
                  { name: 'property', type: 'string' },
                  { name: 'name', type: 'string' },
                  { name: 'culture', type: 'string', nullable: true },
                ],
              },
            },
            {
              name: 'files',
              type: 'array',
              description: 'its file, one for each language where it varies',
              items: {
                type: 'object',
                fields: [
                  { name: 'culture', type: 'string', nullable: true },
                  { name: 'src', type: 'string' },
                  { name: 'name', type: 'string' },
                  { name: 'kept', type: 'boolean', description: 'whether the site still has it' },
                ],
              },
            },
          ],
        },
      },
      {
        name: 'removed',
        type: 'array',
        description: 'versions deleted or cleaned up: a record of each, not restorable',
        items: { type: 'object' },
      },
      { name: 'total', type: 'integer' },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaHistoryCommand)
    return withMediaLibrary(
      flags,
      'media-history',
      async (site) => {
        const history = await site.history(args.item, flags.culture)
        this.say(`${history.page.name}  (${history.page.key})`)
        const now = Date.now()
        const lines = [
          ...history.versions.map((version) => {
            const marks = [
              version.where === 'workspace'
                ? 'This workspace'
                : version.where === 'main'
                  ? 'Main'
                  : '',
              version.draft ? 'current' : '',
            ].filter(Boolean)
            const files = version.files.map(
              (file) =>
                `${file.culture ? `${file.culture}: ` : ''}${file.name}${file.kept ? '' : ', no longer kept'}`,
            )
            return {
              date: version.date,
              text: [
                `  ${version.id.padEnd(8)} ${describeVersion(version, now)}${marks.length > 0 ? `  (${marks.join(', ')})` : ''}`,
                saidChanges(version.changes, history.varies),
                files.length > 0 ? `\n${' '.repeat(11)}${files.join(' · ')}` : '',
              ].join(''),
            }
          }),
          ...history.removed.map((record) => ({
            date: record.date,
            text: `  ${'—'.padEnd(8)} Saved by ${record.by?.name ?? 'the command line or the site'}, ${ago(record.date, now)}  (removed)${saidChanges(record.changes, history.varies)}`,
          })),
        ].sort((a, b) => b.date.localeCompare(a.date))
        for (const line of lines) this.say(line.text)
        return history
      },
      { reading: true },
    )
  }
}
