import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { many } from '../../support/flags.ts'
import {
  reasonFlag,
  skipApprovalFlag,
  withoutApprovalFlag,
  workspaceField,
  workspaceFlag,
} from '../../support/in-workspace.ts'
import { needSection } from '../../support/library.ts'
import { publishArgs, unscheduleAsked } from '../../support/publish.ts'
import { profileFlags } from '../../support/remote.ts'

const times = {
  type: 'object',
  fields: [
    { name: 'culture', type: 'string', nullable: true },
    { name: 'publishAt', type: 'string', nullable: true },
    { name: 'unpublishAt', type: 'string', nullable: true },
  ],
} as const

/** A page's publish schedule taken away (story 591). */
export default class ContentUnschedule extends BaseCommand {
  static override summary = "clear a page's scheduled publish and unpublish"
  static override description = [
    '`content show` lists what is scheduled. Both times go, in every language, unless --culture or --only names which.',
    'It follows the rules a publish does: who may publish the page and edit the language, and its approvals.',
    'With --workspace, a page scheduled in Main and not there is named and left as it is.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content unschedule /Home/Offers',
    '<%= config.bin %> content unschedule /Home/Offers --culture fr-FR --only unpublish',
    '<%= config.bin %> content unschedule /News --descendants --dry-run',
  ]
  static override args = publishArgs
  static override flags = {
    accept: acceptFlag,
    descendants: Flags.boolean({ summary: 'the branch below it too' }),
    culture: many('only this culture; repeatable', '<iso>'),
    only: Flags.string({
      summary: 'clear only this one of the two times',
      options: ['publish', 'unpublish'],
    }),
    'skip-approval': skipApprovalFlag,
    'without-approval': withoutApprovalFlag,
    reason: reasonFlag,
    'dry-run': Flags.boolean({ summary: 'say what would be cleared, and change nothing' }),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override workspaceUse = 'read' as const
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'pages',
        type: 'array',
        description: 'each page whose schedule was cleared, and what was',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            {
              name: 'cleared',
              type: 'array',
              items: times,
            },
          ],
        },
      },
      {
        name: 'scheduledInMain',
        type: 'array',
        description:
          'with --workspace, each page with a time in Main and none there, and what it is: left as it is',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'scheduled', type: 'array', items: times },
          ],
        },
      },
      { name: 'changed', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'refused', 'usage'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentUnschedule)
    needSection(false)
    const result = await unscheduleAsked(this, args.page, flags)
    if (!result.changed) this.changedNothing = true
    return result
  }
}
