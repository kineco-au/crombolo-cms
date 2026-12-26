import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { profileFlags } from '../../../support/remote.ts'
import { ago, describeVersion, saidChanges, saidMerge, withUndo } from '../../../support/undo.ts'

/** A page's versions, newest first (story 353). */
export default class ContentHistory extends BaseCommand {
  static override summary =
    "a page's or Library item's versions, newest first: when, who, what each changed, and what is live"
  static override description = [
    'Each version is named by its key, which `content history show`, `content history compare` and `content rollback` take; `previous` and `latest-published` name the usual ones.',
    'Each version lists the properties it changed from the one before, by language. --culture follows one language: only the versions that touched it, and only its changes; `shared` follows what every language shares.',
    'Saves cleanup removed are listed where they were, with what they changed; they cannot be shown, compared or restored. What was done without a version (unpublished, scheduled, approvals) is listed too.',
    'A version a published workspace wrote names the workspace, who published it and who sent it for approval; `workspaces` lists every workspace published to the page. `content comments --published` lists their comments.',
    '--workspace lists Main’s versions and the workspace’s own together, each marked as one or the other; `content rollback --workspace` rolls back to either.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content history /Home',
    '<%= config.bin %> content history /Home --culture fr-FR',
    '<%= config.bin %> content history library:/Menus/Main',
    '<%= config.bin %> content history /Policies/Terms --workspace "Undo terms"',
    '<%= config.bin %> content history 3f2a…  --profile production -o json',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description:
        'the page: a path or a uuid, or a Library item as library:/…; a uuid on a hosted site',
    }),
  }
  static override flags = {
    culture: Flags.string({
      summary: 'follow one language by its code, or `shared` for what every language shares',
    }),
    workspace: { ...workspaceFlag, summary: 'in this open workspace, by its name or key' },
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'page',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'kind', type: 'string', enum: ['document', 'element'] },
        ],
      },
      { name: 'varies', type: 'boolean', description: 'whether it varies by language' },
      {
        name: 'languages',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'culture', type: 'string' },
            { name: 'name', type: 'string' },
          ],
        },
      },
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
              fields: [
                { name: 'key', type: 'string' },
                { name: 'name', type: 'string' },
              ],
            },
            { name: 'draft', type: 'boolean', description: "the page's draft now" },
            { name: 'live', type: 'boolean', description: 'what is published now' },
            { name: 'kept', type: 'boolean', description: 'kept from cleanup' },
            {
              name: 'liveIn',
              type: 'array',
              description: 'the languages it is served in now',
              items: { type: 'string' },
            },
            {
              name: 'changes',
              type: 'array',
              description: 'what it changed from the version before it; `@name` is the name',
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
              name: 'cultures',
              type: 'array',
              description: 'the languages it published or brought back',
              items: { type: 'string' },
            },
            {
              name: 'where',
              type: 'string',
              enum: ['main', 'workspace'],
              description: "with --workspace: Main's version or the workspace's own",
            },
            {
              name: 'rolledBackTo',
              type: 'string',
              description: 'for a rollback, when the version it brought back was made',
            },
            {
              name: 'workspace',
              type: 'string',
              optional: true,
              description: 'the workspace that wrote it, by its id among `workspaces`',
            },
            {
              name: 'before',
              type: 'object',
              nullable: true,
              optional: true,
              description: 'the version before it; null for the first',
              fields: [
                { name: 'id', type: 'string' },
                { name: 'date', type: 'string' },
              ],
            },
          ],
        },
      },
      {
        name: 'workspaces',
        type: 'array',
        optional: true,
        description:
          'the workspaces published to the page, newest first; left out by a site from before 0.108.0',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'name', type: 'string', description: "the workspace's name" },
            { name: 'date', type: 'string' },
            { name: 'by', type: 'object', nullable: true, description: 'who published it' },
            {
              name: 'sentBy',
              type: 'object',
              nullable: true,
              description: 'who sent it for approval; null when nobody did',
            },
            {
              name: 'goesLiveAt',
              type: 'string',
              nullable: true,
              description: 'when it was set to go live',
            },
            {
              name: 'versions',
              type: 'array',
              description: 'the versions it wrote that are kept, newest first',
              items: { type: 'string' },
            },
            { name: 'cleaned', type: 'boolean', description: 'cleanup removed all it wrote' },
            { name: 'before', type: 'object', nullable: true },
            { name: 'draft', type: 'boolean' },
            { name: 'live', type: 'boolean' },
            { name: 'liveIn', type: 'array', items: { type: 'string' } },
            { name: 'changes', type: 'array' },
            { name: 'cultures', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'events',
        type: 'array',
        description: 'what was done that made no version: unpublished, scheduled, approvals',
        items: {
          type: 'object',
          fields: [
            { name: 'date', type: 'string' },
            { name: 'text', type: 'string' },
            { name: 'detail', type: 'string', nullable: true },
            { name: 'by', type: 'object', nullable: true },
          ],
        },
      },
      { name: 'total', type: 'integer' },
      {
        name: 'removed',
        type: 'array',
        description: 'saves cleanup removed: a record of each, not restorable',
        items: {
          type: 'object',
          fields: [
            { name: 'date', type: 'string' },
            { name: 'kind', type: 'string' },
            { name: 'by', type: 'object', nullable: true },
            { name: 'changes', type: 'array' },
            { name: 'restorable', type: 'boolean' },
            { name: 'workspace', type: 'string', optional: true },
          ],
        },
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentHistory)
    const inWorkspace = flags.workspace ? { named: flags.workspace, reading: true } : undefined
    return withUndo(
      flags,
      'content-history',
      async (site) => {
        const history = await site.history(args.page, flags.culture ?? 'all')
        this.say(`${history.page.name}  (${history.page.key})`)
        const now = Date.now()
        const published = history.workspaces ?? []
        const mergeOf = (id: string | undefined) => {
          const merge = published.find((m) => m.id === id)
          return merge ? saidMerge(merge) : ''
        }
        const lines = [
          ...history.versions.map((version) => {
            const live = version.liveIn.length > 0 ? `live in ${version.liveIn.join(', ')}` : ''
            const marks = [
              version.where === 'workspace'
                ? 'This workspace'
                : version.where === 'main'
                  ? 'Main'
                  : '',
              version.draft ? (site.workspace ? 'current' : 'the draft') : '',
              version.rolledBackTo ? `rolled back to ${when(version.rolledBackTo)}` : '',
              live || (version.live ? 'live' : ''),
              version.kept ? 'kept' : '',
              mergeOf(version.workspace),
            ].filter(Boolean)
            return {
              date: version.date,
              text: `  ${version.id.padEnd(8)} ${describeVersion(version, now)}${marks.length > 0 ? `  (${marks.join(', ')})` : ''}${saidChanges(version.changes, history.varies)}`,
            }
          }),
          ...history.events.map((event) => ({
            date: event.date,
            text: `  ${'·'.padEnd(8)} ${event.text} by ${event.by?.name ?? 'the site'}, ${ago(event.date, now)}${event.detail ? `  (${event.detail})` : ''}`,
          })),
          ...history.removed.map((record) => ({
            date: record.date,
            text: `  ${'—'.padEnd(8)} Saved by ${record.by?.name ?? 'the command line or the site'}, ${ago(record.date, now)}  (${['removed by cleanup', mergeOf(record.workspace)].filter(Boolean).join(', ')})${saidChanges(record.changes, history.varies)}`,
          })),
          ...published
            .filter(
              (merge) =>
                ![...history.versions, ...history.removed].some((v) => v.workspace === merge.id),
            )
            .map((merge) => ({
              date: merge.date,
              text: `  ${'·'.padEnd(8)} ${merge.name} published by ${merge.by?.name ?? 'the site'}, ${ago(merge.date, now)}${merge.sentBy ? `  (sent by ${merge.sentBy.name})` : ''}`,
            })),
        ].sort((a, b) => b.date.localeCompare(a.date))
        for (const line of lines) this.say(line.text)
        if (history.versions.length === 0) this.say('  It has no versions.')
        return history
      },
      inWorkspace,
    )
  }
}

/** "2026-12-15 11:05", in UTC, as the command line dates a version. */
const when = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`
