import { SITE_SEARCH_LEVELS, type SiteSearchLevel } from '@crombolo/core'
import {
  allProperties,
  EXTENSION_FIELD_TYPE,
  type PropertyChanges,
  updateProperty,
} from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import {
  extensionFieldOf,
  fieldChangesOf,
  fieldFlags,
  settingsSaid,
} from '../../../support/field-flags.ts'
import { commitTypeEdit, editFlags, editSpec, findType } from '../../../support/type-edit.ts'
import { loadTypes } from '../../../support/types.ts'
import { TypesCommand } from '../../../support/workspace-types.ts'

const yesNo = (summary: string) => Flags.boolean({ summary, allowNo: true })

/** A property's name, description, validation, variance or data type (story 248). */
export default class TypesPropertyUpdate extends TypesCommand {
  static override summary =
    "change a property's name, description, validation, variance or data type, or a form's field's settings"
  static override description = [
    "A new data type is taken only where the property's stored values convert to it; otherwise it is refused with what the values are. Checked against the site first, then applied, unless --no-apply.",
    'Each --no- form turns a setting off: --no-mandatory, --no-vary-by-culture. `--regex ""` takes the validation away.',
    "A form's type's field takes its choices, limits, autocomplete and condition too. --choice replaces the choices with those given; another data type takes away the settings it has no use for. A field an extension makes takes its settings with --set.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> types property update article title --name Headline --mandatory',
    '<%= config.bin %> types property update article summary --type richtext --dry-run',
    '<%= config.bin %> types property update tableBooking guests --min 1 --max 12',
    '<%= config.bin %> types property update tableBooking company --show-always',
    '<%= config.bin %> types property update delivery postcode --set country=GB',
  ]
  static override args = {
    type: Args.string({ required: true, description: "the type's alias" }),
    property: Args.string({ required: true, description: "the property's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its name', helpValue: '<name>' }),
    description: Flags.string({ summary: 'its description; "" for none', helpValue: '<text>' }),
    mandatory: yesNo('it must be filled in'),
    'mandatory-message': Flags.string({
      summary: 'what is said when it is left empty; "" for the usual words',
      helpValue: '<text>',
    }),
    regex: Flags.string({
      summary: 'what a value must match; "" for nothing',
      helpValue: '<pattern>',
    }),
    'regex-message': Flags.string({
      summary: 'what an editor is told when it does not',
      helpValue: '<text>',
    }),
    'vary-by-culture': yesNo('its value differs by language'),
    'vary-by-segment': yesNo('its value differs by segment'),
    type: Flags.string({
      summary: "its data type, or for a form's type an extension's field: acme-forms/postcode",
      helpValue: '<data type>',
    }),
    'member-can-view': yesNo('member types: the member sees it on their profile'),
    'member-can-edit': yesNo('member types: the member may change it on their profile'),
    sensitive: yesNo('forms and member types: hidden from users who may not see sensitive data'),
    'site-search': Flags.string({
      summary: 'how much it counts when visitors search the site; off leaves it out',
      options: [...SITE_SEARCH_LEVELS, 'off'],
    }),
    ...fieldFlags(true),
    ...editFlags,
    accept: fieldFlags(true).accept,
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(TypesPropertyUpdate)
    const found = findType(await this.typesNaming(flags, args.type), args.type, flags.kind)
    const blank = (value: string | undefined) => (value === undefined ? undefined : value || null)
    const { set } = loadTypes(found.config)
    const property = allProperties(found.type).find((p) => p.alias === args.property)
    const extension = await extensionFieldOf(
      found.config,
      flags.type,
      flags.set,
      property?.formField?.extension,
    )
    const dataType = extension ? EXTENSION_FIELD_TYPE : flags.type
    const field = await fieldChangesOf(this, found, set, dataType ?? property?.type ?? '', flags)
    const changes: PropertyChanges = {
      name: flags.name,
      description: flags.description,
      mandatory: flags.mandatory,
      mandatoryMessage: blank(flags['mandatory-message']),
      regex: blank(flags.regex),
      regexMessage: blank(flags['regex-message']),
      variesByCulture: flags['vary-by-culture'],
      variesBySegment: flags['vary-by-segment'],
      dataType,
      memberCanView: flags['member-can-view'],
      memberCanEdit: flags['member-can-edit'],
      sensitive: flags.sensitive,
      siteSearch:
        flags['site-search'] === 'off'
          ? false
          : (flags['site-search'] as SiteSearchLevel | undefined),
      field: { ...field.changes, ...(extension ? { extension } : {}) },
    }
    const result = updateProperty(found.type, args.property, changes, set)
    const said = (flag: boolean | undefined, yes: string, no: string) =>
      flag === undefined ? [] : [`  ${flag ? yes : no}`]
    const change = [
      `"${args.property}" on "${found.type.name}":`,
      ...(flags.name ? [`  named "${flags.name}"`] : []),
      ...(flags.description !== undefined
        ? [flags.description ? '  described anew' : '  no description']
        : []),
      ...said(flags.mandatory, 'mandatory', 'not mandatory'),
      ...(flags.regex !== undefined
        ? [flags.regex ? `  must match ${flags.regex}` : '  no validation']
        : []),
      ...said(flags['vary-by-culture'], 'varies by language', 'does not vary by language'),
      ...said(flags['vary-by-segment'], 'varies by segment', 'does not vary by segment'),
      ...(flags.type ? [`  a ${flags.type}`] : []),
      ...(extension ? settingsSaid(extension) : []),
      ...said(flags['member-can-view'], 'seen by the member', 'not seen by the member'),
      ...said(flags['member-can-edit'], 'changed by the member', 'not changed by the member'),
      ...(flags['site-search']
        ? [
            flags['site-search'] === 'off'
              ? '  not in site search'
              : `  counts ${flags['site-search']} in site search`,
          ]
        : []),
      ...said(flags.sensitive, 'sensitive', 'not sensitive'),
      ...(flags['mandatory-message'] !== undefined
        ? [
            flags['mandatory-message']
              ? `  left empty: "${flags['mandatory-message']}"`
              : '  the usual words when left empty',
          ]
        : []),
      ...field.said,
    ]
    return commitTypeEdit(this, found, result, change, flags)
  }
}
