import { BaseCommand } from '../../base.ts'
import { changeArg, changeField, onChange } from '../../support/change-commands.ts'
import { siteFlags, whereField } from '../../support/workspace-commands.ts'

/** Makes a change that has no workspace one to work in (story 1148). */
export default class ChangesEdit extends BaseCommand {
  static override summary = 'make a change with no workspace a workspace, to go on with it there'
  static override description =
    'You are in it, with whoever made it. It keeps its name, with a number after it where a workspace has that name. One that is scheduled, waiting for approval or in a release is refused, saying what to do first.'
  static override examples = ['<%= config.bin %> changes edit "Spring offer"']
  static override args = { change: changeArg }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      changeField,
      {
        name: 'workspace',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesEdit)
    return onChange(this, flags, args.change, 'edit', async (site, change) => {
      const { key, name } = await site.json<{ key: string; name: string }>(
        'POST',
        `workspaces/${change.key}/editable`,
      )
      this.say(`  the workspace "${name}" holds it: name it with --workspace to go on`)
      return { workspace: { key, name } }
    })
  }
}
