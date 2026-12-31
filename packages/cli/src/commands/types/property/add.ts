import type { FormFieldSettings } from '@crombolo/core'
import { addProperty, EXTENSION_FIELD_TYPE } from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import {
  extensionFieldOf,
  fieldChangesOf,
  fieldFlags,
  settingsSaid,
} from '../../../support/field-flags.ts'
import {
  commitTypeEdit,
  editFlags,
  editSpec,
  findType,
  KIND_NOUNS,
} from '../../../support/type-edit.ts'
import { loadTypes } from '../../../support/types.ts'
import { TypesCommand } from '../../../support/workspace-types.ts'

/** A property added to a type, in a tab (story 248; `types add-property` before it). */
export default class TypesPropertyAdd extends TypesCommand {
  static override summary = 'add a property to a type'
  static override description =
    'It goes at the end of the tab named, or of the first tab; a tab that does not exist yet is added. Checked against the site first, then applied, unless --no-apply.'
  static override examples = [
    '<%= config.bin %> types property add article summary --type textarea --mandatory',
    '<%= config.bin %> types property add article heroImage --type imageMediaPicker --tab Media',
    '<%= config.bin %> types property add delivery postcode --type acme-forms/postcode --set country=AU',
    '<%= config.bin %> types property add tableBooking seat --type dropdown --choice Window --choice Bar --show-when "guests>1"',
  ]
  static override args = {
    type: Args.string({ required: true, description: "the type's alias" }),
    alias: Args.string({ required: true, description: "the property's alias" }),
  }
  static override flags = {
    type: Flags.string({
      summary: "its data type, or for a form's type an extension's field: acme-forms/postcode",
      helpValue: '<data type>',
      required: true,
    }),
    name: Flags.string({ summary: 'its name', helpValue: '<name>' }),
    description: Flags.string({ summary: 'its description', helpValue: '<text>' }),
    mandatory: Flags.boolean({ summary: 'it must be filled in' }),
    sensitive: Flags.boolean({
      summary: 'forms and member types: hidden from users who may not see sensitive data',
    }),
    tab: Flags.string({ summary: 'the tab it goes in', helpValue: '<tab>' }),
    ...fieldFlags(false),
    ...editFlags,
    accept: fieldFlags(false).accept,
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(TypesPropertyAdd)
    const found = findType(await this.typesNaming(flags, args.type), args.type, flags.kind)
    const { set } = loadTypes(found.config)
    const extension = await extensionFieldOf(found.config, flags.type, flags.set)
    const type = extension ? EXTENSION_FIELD_TYPE : flags.type
    const { changes, said } = await fieldChangesOf(this, found, set, type, flags)
    const result = addProperty(found.type, {
      alias: args.alias,
      type,
      name: flags.name,
      description: flags.description,
      mandatory: flags.mandatory,
      sensitive: flags.sensitive,
      tab: flags.tab,
      field: { ...changes, ...(extension ? { extension } : {}) } as FormFieldSettings,
    })
    const where = result.ok && result.tab ? ` in the tab "${result.tab}"` : ''
    return commitTypeEdit(
      this,
      found,
      result,
      [
        `The ${KIND_NOUNS[found.described]} "${found.type.name}" gains "${args.alias}" (${flags.type}${flags.mandatory ? ', mandatory' : ''}${flags.sensitive ? ', sensitive' : ''})${where}.`,
        ...(extension ? settingsSaid(extension) : []),
        ...said,
      ],
      flags,
    )
  }
}
