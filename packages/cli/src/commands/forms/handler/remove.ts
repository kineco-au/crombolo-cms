import { removeFormHandler } from '@crombolo/schema'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import {
  commitFormEdit,
  findForm,
  formEditFlags,
  formEditSpec,
} from '../../../support/form-edit.ts'

/** A form handler removed (story 251). */
export default class FormsHandlerRemove extends BaseCommand {
  static override aliases = ['forms:workflow:remove']
  static override deprecateAliases = true
  static override summary = 'remove a handler from a form'
  static override examples = ['<%= config.bin %> forms handler remove contact "Tell the team"']
  static override args = {
    form: Args.string({ required: true, description: "the form's alias" }),
    handler: Args.string({ required: true, description: "the handler's name" }),
  }
  static override flags = { ...formEditFlags }
  static override access = 'site' as const
  static override section = 'structure' as const
  static override spec = formEditSpec

  async run() {
    const { args, flags } = await this.parse(FormsHandlerRemove)
    const found = await findForm(args.form)
    const result = removeFormHandler(found.form, args.handler)
    return commitFormEdit(
      this,
      found,
      result,
      [`The handler "${args.handler}" is removed from "${found.form.name}".`],
      flags,
    )
  }
}
