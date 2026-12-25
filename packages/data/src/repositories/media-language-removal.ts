/** What media holds in a language taken out of the site: its names, values and files go (story 581). */
import { FILE_VALUE_EDITORS, fileAddress, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import { queueForSearch } from '../search.ts'

const MEDIA = [ObjectTypes.Media, ObjectTypes.WorkspaceMedia]

/** Deletes them, in Main, its history and every workspace; answers the files they named. */
export async function dropMediaLanguage(
  tx: Db,
  languageId: number,
): Promise<{ files: string[]; nodeIds: number[] }> {
  const media = () => tx.q.selectFrom('node').select('id').where('node_object_type', 'in', MEDIA)
  const values = await tx.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .select(['v.node_id', 'v.varchar_value', 'v.text_value', 'd.editor_alias'])
    .where('v.language_id', '=', languageId)
    .where('v.node_id', 'in', media())
    .execute()
  const names = await tx.q
    .selectFrom('document_culture_variation')
    .select('node_id')
    .where('language_id', '=', languageId)
    .where('node_id', 'in', media())
    .execute()
  const files = values.flatMap((row) => {
    const src = FILE_VALUE_EDITORS.has(String(row.editor_alias))
      ? fileAddress(row.varchar_value ?? row.text_value)
      : null
    return src ? [src] : []
  })
  for (const table of [
    'property_value',
    'document_culture_variation',
    'workspace_document_culture',
  ] as const)
    await tx.q
      .deleteFrom(table)
      .where('language_id', '=', languageId)
      .where('node_id', 'in', media())
      .execute()
  for (const table of ['content_version_culture_variation', 'content_version_language'] as const)
    await tx.q
      .deleteFrom(table)
      .where('language_id', '=', languageId)
      .where('version_id', 'in', (eb) =>
        eb.selectFrom('content_version').select('id').where('node_id', 'in', media()),
      )
      .execute()
  const nodeIds = [...new Set([...values, ...names].map((row) => Number(row.node_id)))]
  for (const ids of inChunks(nodeIds)) await queueForSearch(tx, ids)
  return { files: [...new Set(files)], nodeIds }
}
