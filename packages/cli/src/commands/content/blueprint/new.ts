import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { contentSite } from '../../../support/content-site.ts'
import { changeFlags, heldIn, workspaceField } from '../../../support/in-workspace.ts'
import { profileFlags } from '../../../support/remote.ts'

/** A page's values saved as a blueprint (story 358), as "Create Document Blueprint" saves one. */
export default class ContentBlueprintNew extends BaseCommand {
  static override summary = "save a page's values as a blueprint of its type"
  static override description = [
    "A blueprint is a page's values saved as a starting point for new pages of its type: `content new --blueprint` starts a page from one, as the back office offers one when a page is made.",
    'It keeps the values the page has there now, and the names it has in its other languages. Its name is the one given, unique among the blueprints of its type.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content blueprint new "Landing page" --from /About',
  ]
  static override args = {
    name: Args.string({ required: true, description: "the blueprint's name" }),
  }
  static override flags = {
    from: Flags.string({
      required: true,
      summary: 'the page whose values it keeps, by path or key',
      helpValue: '<page>',
    }),
    ...changeFlags,
    ...profileFlags,
  }
  static override audit = {
    category: 'content',
    action: 'Create',
    entityType: 'DocumentBlueprint',
  } as const
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'type', type: 'string', description: "its type's alias" },
      { name: 'from', type: 'string', description: "the page's path" },
      { name: 'changed', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'usage', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentBlueprintNew)
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const made = await site.newBlueprint({ name: args.name, from: flags.from })
    this.auditKey = made.key
    this.say(`Saved "${made.from}" as the blueprint "${made.name}" (${made.type})`)
    if (made.workspace !== null) this.say(heldIn({ name: made.workspace }))
    return { ...made, changed: true }
  }
}
