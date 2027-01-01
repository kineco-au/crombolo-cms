import { ContentTypeRepository } from '@crombolo/data'
import { usesOf } from '@crombolo/schema'
import { bootstrapDatabase, type TypeUse, typeUses, usesSaid } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../../errors.ts'
import {
  commitDataTypeEdit,
  commitTypeEdit,
  editFlags,
  editSpec,
  type FoundType,
  findDataType,
  findType,
  KIND_NOUNS,
  TYPE_KINDS,
} from '../../support/type-edit.ts'
import { loadTypes } from '../../support/types.ts'
import { TypesCommand } from '../../support/workspace-types.ts'
import { isDataType } from './update.ts'

/** A type or data type taken out of the site (stories 248, 249); refused while something uses it. */
export default class TypesRemove extends TypesCommand {
  static override summary = 'remove a type or data type the site no longer needs'
  static override description = [
    'A type is refused while anything uses it, naming what does: items made of it, items with blocks of it, and types and data types that name it. --retire retires it though items use it: nothing is deleted, its items keep their values, and the type can come back.',
    'A data type is refused while a property uses it, naming them. `crombolo types show <alias>` says what uses either.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> types remove oldBanner',
    '<%= config.bin %> types remove event --retire',
    '<%= config.bin %> types remove shortText',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the type's or data type's alias" }),
  }
  static override flags = {
    retire: Flags.boolean({
      summary: 'types: retire it though items use it; they stay, with their values',
    }),
    ...editFlags,
    kind: Flags.string({
      summary: 'the kind, when two share the alias',
      options: [...TYPE_KINDS, 'data'],
    }),
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(TypesRemove)
    const config = await this.typesNaming(flags, args.alias)
    if (isDataType(config, args.alias, flags.kind)) {
      if (flags.retire)
        throw new CliError('usage', '--retire is for types; a data type has no items of its own.')
      const found = findDataType(config, args.alias)
      const using = usesOf(loadTypes(found.config).set, found.dataType.alias).filter(
        (u) => u.property,
      )
      if (using.length > 0)
        throw new CliError('refused', `"${found.dataType.alias}" is used, so it was not removed.`, {
          hint: 'Give those properties another data type with `crombolo types property update <type> <property> --type <data type>` first.',
          details: using.map((u) => `${u.by}.${u.property}`),
        })
      return commitDataTypeEdit(
        this,
        found,
        null,
        [`The data type "${found.dataType.name}" (${found.dataType.alias}) is removed.`],
        flags,
      )
    }
    const found = findType(config, args.alias, flags.kind)
    await this.#refuseUsed(found, flags.retire === true)
    const noun = KIND_NOUNS[found.described]
    return commitTypeEdit(
      this,
      found,
      { ok: true, type: null },
      [
        `The ${noun} "${found.type.name}" (${found.type.alias}) is removed${flags.retire ? ', and retired with its items kept' : ''}.`,
      ],
      flags,
    )
  }

  /** The check the back office and the Management API delete by (story 972). */
  async #refuseUsed({ config, kind, type }: FoundType, retire: boolean): Promise<void> {
    // The hosted site counts them.
    if (config.there) return
    const { db } = await bootstrapDatabase(config.main ?? config)
    try {
      const scope = config.workspace ? { workspace: config.workspace } : {}
      const held = await new ContentTypeRepository(db, { kind, ...scope }).byAlias(type.alias)
      const asked = { key: held?.key, alias: type.alias, kind }
      const uses = await typeUses(db, asked, loadTypes(config).set, scope)
      const content = ({ item }: TypeUse) => item !== undefined
      const inUse = usesSaid(retire ? uses.filter((use) => !content(use)) : uses)
      if (!inUse) {
        if (config.workspace === undefined || !uses.some(content)) return
        throw new CliError(
          'refused',
          'A workspace cannot retire a type items are made of. Nothing was changed.',
          {
            hint: `Retire it here: \`crombolo types remove ${type.alias} --retire --no-apply\`, then \`crombolo types sync --force-retire-types\`.`,
            details: [usesSaid(uses.filter(content)) ?? ''],
          },
        )
      }
      throw new CliError('refused', inUse, {
        hint: uses.every(content)
          ? '--retire retires the type and keeps what is made of it.'
          : undefined,
      })
    } finally {
      await db.close()
    }
  }
}
