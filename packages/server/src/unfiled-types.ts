/**
 * Story 1166: the types an earlier release left with an alias no file can be named for, so that
 * nothing in the site's files says them. docs/workspaces.md, "A type with no file".
 */
import { normaliseUuid } from '@crombolo/core'
import {
  CONTENT_TYPE_OBJECT_TYPES,
  type ContentTypeKind,
  type Db,
  fromDbBool,
} from '@crombolo/data'
import {
  CONTENT_TYPES_DIR,
  definitionAliasProblem,
  MEDIA_TYPES_DIR,
  type SchemaContentType,
} from '@crombolo/schema'

export interface UnfiledType {
  key: string
  kind: ContentTypeKind
  /** As much of it as a change to it is told from. */
  type: Pick<SchemaContentType, 'alias' | 'name' | 'isElement'>
}

/** Main's, by key. */
export async function unfiledTypes(db: Db): Promise<Map<string, UnfiledType>> {
  const out = new Map<string, UnfiledType>()
  for (const kind of ['document', 'media', 'member'] as const) {
    const rows = await db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id', 'n.text', 'ct.alias', 'ct.is_element'])
      .where('ct.workspace_id', 'is', null)
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', CONTENT_TYPE_OBJECT_TYPES[kind].item)
      .execute()
    for (const row of rows) {
      const alias = String(row.alias ?? '')
      if (definitionAliasProblem(kind, alias) === undefined) continue
      const key = normaliseUuid(String(row.unique_id))
      const type = { alias, name: String(row.text ?? ''), isElement: fromDbBool(row.is_element) }
      out.set(key, { key, kind, type })
    }
  }
  return out
}

const PLACE = new RegExp(
  `^components/(?:${CONTENT_TYPES_DIR}|${MEDIA_TYPES_DIR})/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\\.type\\.ts$`,
)

/** Where a workspace notes that it deletes one: no definition has a name like it. */
export const unfiledPlace = ({ kind, key }: Pick<UnfiledType, 'kind' | 'key'>): string =>
  `components/${kind === 'media' ? MEDIA_TYPES_DIR : CONTENT_TYPES_DIR}/${normaliseUuid(key)}.type.ts`

/** The key of the type a path notes the deletion of. */
export const unfiledAt = (path: string): string | undefined => PLACE.exec(path)?.[1]

/** Why the deletion of one is never undone; `name` is what it was called. */
export const unfiledNotBack = (name: string): string =>
  `The type "${name}" had no file, so its deletion can’t be reverted.`

/** What stands for its text there. */
export const unfiledText = ({ type }: UnfiledType): string =>
  `// A type with no file, as its alias can't name one.\nname: ${JSON.stringify(type.name)}\nalias: ${JSON.stringify(type.alias)}\n`
