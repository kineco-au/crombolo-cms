import { updateFormHandler } from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import {
  commitFormEdit,
  findForm,
  formEditFlags,
  formEditSpec,
  handlerFlags,
  handlerSettingsOf,
} from '../../../support/form-edit.ts'

/** A form handler's name, trigger or settings (story 251). */
export default class FormsHandlerUpdate extends BaseCommand {
  static override aliases = ['forms:workflow:update']
  static override deprecateAliases = true
  static override summary = "change a form handler's name, when it runs, or its settings"
  static override description =
    'Settings given are merged over those it has; --unset takes one away.'
  static override examples = [
    '<%= config.bin %> forms handler update contact "Tell the team" --to sales@example.com --to support@example.com',
    '<%= config.bin %> forms handler update contact "Tell the team" --unset cc --on approve',
  ]
  static override args = {
    form: Args.string({ required: true, description: "the form's alias" }),
    handler: Args.string({ required: true, description: "the handler's name" }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its new name', helpValue: '<name>' }),
    ...handlerFlags,
    unset: Flags.string({ summary: 'take a setting away', helpValue: '<setting>', multiple: true }),
    ...formEditFlags,
  }
  static override access = 'site' as const
  static override section = 'structure' as const
  static override spec = formEditSpec

  async run() {
    const { args, flags } = await this.parse(FormsHandlerUpdate)
    const found = await findForm(args.form)
    const { settings, said } = handlerSettingsOf(flags)
    const on = flags.on as 'submit' | 'approve' | undefined
    const result = updateFormHandler(found.form, args.handler, {
      name: flags.name,
      on,
      settings,
      unset: flags.unset,
    })
    return commitFormEdit(
      this,
      found,
      result,
      [
        `The handler "${args.handler}" on "${found.form.name}":`,
        ...(flags.name ? [`  named "${flags.name}"`] : []),
        ...(on ? [`  runs on ${on}`] : []),
        ...said,
        ...(flags.unset ?? []).map((key) => `  no ${key}`),
      ],
      flags,
    )
  }
}
