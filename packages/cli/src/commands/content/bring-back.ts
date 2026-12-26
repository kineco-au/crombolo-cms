import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { contentSite } from '../../support/content-site.ts'
import { many } from '../../support/flags.ts'
import { heldIn, workspaceField } from '../../support/in-workspace.ts'
import { publishArgs } from '../../support/publish.ts'
import { profileFlags } from '../../support/remote.ts'

/** A page taken down brought back in a workspace (story 793). */
export default class ContentBringBack extends BaseCommand {
  static override summary = 'bring back a page taken down, so it goes live with its workspace'
  static override description = [
    'A page taken down stays down when its workspace is published, even when it is changed there: this makes it go live with it. It undoes `content unpublish --workspace` too.',
    '--culture for one language; without it, every language the page is down in.',
    'A Library element is named `library:/…`.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content bring-back "/Home/Visit us" --workspace "Spring sale"',
  ]
  static override args = publishArgs
  static override flags = {
    workspace: Flags.string({
      summary: 'the workspace, by its name or key, opened if there is none',
      helpValue: '<name>',
      required: true,
    }),
    culture: many('only this culture; repeatable', '<iso>'),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'cultures', type: 'array', items: { type: 'string' } },
      workspaceField,
    ],
    errors: ['not_found', 'refused', 'usage'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentBringBack)
    const { library, key, name, path, cultures, workspace } = await (
      await contentSite(this, flags)
    ).bringBack({
      ref: args.page,
      cultures: flags.culture,
    })
    this.say(
      `  brought back ${library ? path : name}${cultures.length > 0 ? ` in ${cultures.join(', ')}` : ''}`,
    )
    if (workspace !== null) this.say(heldIn({ name: workspace }))
    return { key, name, cultures, ...(library ? {} : { workspace }) }
  }
}
