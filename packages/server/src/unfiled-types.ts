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
  SYSTEM_CONTENT_TYPES,
  SYSTEM_MEDIA_TYPES,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import {
  CONTENT_TYPES_DIR,
  definitionAliasProblem,
  MEDIA_TYPES_DIR,
  type SchemaContentType,
  type SchemaSet,
} from '@crombolo/schema'

export interface UnfiledType {
  key: string
  kind: ContentTypeKind
  /** As much of it as a change to it is told from. */
  type: Pick<SchemaContentType, 'alias' | 'name' | 'isElement'>
}

/** Every type of Main's, by key. */
export async function typesInMain(db: Db): Promise<Map<string, UnfiledType>> {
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
      const key = normaliseUuid(String(row.unique_id))
      const type = {
        alias: String(row.alias ?? ''),
        name: String(row.text ?? ''),
        isElement: fromDbBool(row.is_element),
      }
      out.set(key, { key, kind, type })
    }
  }
  return out
}

const unnameable = ({ kind, type }: UnfiledType): boolean =>
  definitionAliasProblem(kind, type.alias) !== undefined

/** Main's whose alias no file can have, by key. */
export const unfiledTypes = async (db: Db): Promise<Map<string, UnfiledType>> =>
  new Map([...(await typesInMain(db))].filter(([, one]) => unnameable(one)))

/** Those of these that neither set defines (story 1285): one that `was` had is taken away by what changed. */
export function typesWithNoFile(
  types: ReadonlyMap<string, UnfiledType>,
  sets: readonly SchemaSet[],
): Set<string> {
  const keys = new Set<string>([...SYSTEM_MEDIA_TYPES, ...SYSTEM_CONTENT_TYPES].map((t) => t.key))
  keys.add(SYSTEM_MEMBER_TYPE.key)
  const names = new Set<string>()
  for (const set of sets)
    for (const [kind, list] of [
      ['document', set.contentTypes],
      ['media', set.mediaTypes ?? []],
      ['member', set.memberTypes ?? []],
    ] as const)
      for (const { key, alias } of list) {
        if (key) keys.add(normaliseUuid(key))
        names.add(`${kind}:${alias}`)
      }
  return new Set(
    [...types.values()]
      .filter(({ key, kind, type }) => !keys.has(key) && !names.has(`${kind}:${type.alias}`))
      .map(({ key }) => key),
  )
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
export const unfiledText = (one: UnfiledType): string => {
  const { type } = one
  return `// A type with no file${unnameable(one) ? ", as its alias can't name one" : ''}.\nname: ${JSON.stringify(type.name)}\nalias: ${JSON.stringify(type.alias)}\n`
}
