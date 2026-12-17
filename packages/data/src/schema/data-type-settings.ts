/**
 * Migration 131 — data types with the editors and settings Umbraco 19 has (story 630), in
 * Shared and in every workspace. A contract, as no release before reads what it writes.
 */
import { currentDataType, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import type { Migration } from '../migrations.ts'
import { STATE_DEFAULT_LANGUAGE_PAGES } from './default-language-pages.ts'

export const STATE_DATA_TYPE_SETTINGS = '{5e9a2c47-0131-4b8f-a3d6-0f4a6e8b0131}'

/** A stored configuration, or undefined where it does not read and is left as it is. */
function parsed(config: string | null): Record<string, unknown> | undefined {
  if (!config) return {}
  try {
    const value = JSON.parse(config) as unknown
    if (Array.isArray(value))
      return Object.fromEntries(
        (value as Array<{ alias: string; value: unknown }>).map((v) => [v.alias, v.value]),
      )
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

export const dataTypeSettingsMigration: Migration = {
  from: STATE_DEFAULT_LANGUAGE_PAGES,
  to: STATE_DATA_TYPE_SETTINGS,
  name: 'ConvertDataTypeSettings',
  kind: 'contract',
  contracts: 'CreateContentSchema',
  release: '0.103.0',
  async up(db: Db) {
    const rows = await db.q
      .selectFrom('data_type')
      .select(['node_id', 'editor_alias', 'editor_ui_alias', 'config'])
      .execute()
    for (const row of rows) {
      const config = parsed(row.config)
      if (!config) continue
      const was = { editor: row.editor_alias, editorUi: row.editor_ui_alias, config }
      const now = currentDataType(was)
      if (now === was) continue
      await db.q
        .updateTable('data_type')
        .set({
          editor_alias: now.editor,
          editor_ui_alias: now.editorUi,
          config: JSON.stringify(now.config),
        })
        .where('node_id', '=', row.node_id)
        .execute()
    }
  },
}

/** A block property whose minimum no longer stops it being published empty. */
export interface BlockMinimum {
  key: string
  typeAlias: string
  alias: string
  name: string
  minimum: number
}

export const blockMinimumMessage = (left: BlockMinimum): string =>
  `"${left.name}" (${left.typeAlias}.${left.alias}) asks for at least ${left.minimum} and is not required, so it can now be published empty: require it to keep it filled`

/** Each, in Shared: the upgrade lists them and changes none. */
export async function blockMinimums(db: Db): Promise<BlockMinimum[]> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('content_type as t', 't.node_id', 'p.content_type_id')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select(['p.unique_id', 'p.alias', 'p.name', 'p.mandatory', 't.alias as type', 'd.config'])
    .where('d.editor_alias', 'in', ['Umbraco.BlockList', 'Umbraco.BlockGrid'])
    .where('p.retired_at', 'is', null)
    .where('n.node_object_type', 'in', [
      ObjectTypes.DocumentType,
      ObjectTypes.MediaType,
      ObjectTypes.MemberType,
    ])
    .orderBy('t.alias')
    .orderBy('p.alias')
    .execute()
  return rows.flatMap((row) => {
    const limit = parsed(row.config)?.validationLimit as { min?: unknown } | undefined
    const minimum = Number(limit?.min ?? 0)
    if (!(minimum > 0) || fromDbBool(row.mandatory)) return []
    return [
      {
        key: String(row.unique_id),
        typeAlias: String(row.type),
        alias: String(row.alias),
        name: String(row.name ?? row.alias),
        minimum,
      },
    ]
  })
}
