import { addTab } from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { commitTypeEdit, editFlags, editSpec, findType } from '../../../support/type-edit.ts'
import { TypesCommand } from '../../../support/workspace-types.ts'

/** A tab added to a type (story 248). */
export default class TypesTabAdd extends TypesCommand {
  static override summary = 'add a tab to a type'
  static override examples = ['<%= config.bin %> types tab add article SEO --after Content']
  static override args = {
    type: Args.string({ required: true, description: "the type's alias" }),
    name: Args.string({ required: true, description: "the tab's name" }),
  }
  static override flags = {
    before: Flags.string({
      summary: 'the tab it goes before',
      helpValue: '<tab>',
      exclusive: ['after'],
    }),
    after: Flags.string({ summary: 'the tab it goes after', helpValue: '<tab>' }),
    ...editFlags,
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(TypesTabAdd)
    const found = findType(await this.typesNaming(flags, args.type), args.type, flags.kind)
    return commitTypeEdit(
      this,
      found,
      addTab(found.type, args.name, { before: flags.before, after: flags.after }),
      [`"${found.type.name}" gains the tab "${args.name}".`],
      flags,
    )
  }
}
