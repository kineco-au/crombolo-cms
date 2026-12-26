/**
 * What authorization needs from the database: where nodes sit in their trees,
 * and each signed-in user's combined start nodes, group verbs and languages.
 */
import type { NodeChain, NodeLookup, Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, ObjectTypes, unionStartNodes } from '@crombolo/core'
import {
  type Db,
  isOfType,
  NodeRepository,
  nodePlaces,
  pagesBelow,
  UserRepository,
} from '@crombolo/data'

/** Where nodes sit: Main's, or as a workspace has them, its own copy of one first. */
export function createNodeLookup(db: Db, workspace?: number): NodeLookup {
  const nodes = new NodeRepository(db, { workspace })
  const byKeys = async (objectTypes: readonly string[], keys: readonly string[]) => {
    const wanted = keys.filter((k) => /^[0-9a-f-]{32,36}$/i.test(k)).map(normaliseUuid)
    const rows = (await nodes.byKeys(wanted)).filter((row) =>
      objectTypes.some((type) => isOfType(row, type, workspace)),
    )
    const places = await nodePlaces(db, rows, workspace)
    return new Map<string, NodeChain>(
      rows.flatMap((row) => {
        const place = places.get(row.id)
        return place ? [[normaliseUuid(row.key), place] as const] : []
      }),
    )
  }
  return {
    documents: (keys) => byKeys([ObjectTypes.Document], keys),
    media: (keys) => byKeys([ObjectTypes.Media], keys),
    blueprints: (keys) =>
      byKeys([ObjectTypes.DocumentBlueprint, ObjectTypes.DocumentBlueprintContainer], keys),
    elements: (keys) => byKeys([ObjectTypes.Element, ObjectTypes.ElementContainer], keys),
    documentDescendants: (key) => pagesBelow(db, key, workspace),
    async versionDocument(versionId) {
      const id = Number(versionId)
      if (!Number.isInteger(id)) return undefined
      const row = await db.q
        .selectFrom('content_version as cv')
        .innerJoin('node as n', 'n.id', 'cv.node_id')
        .select('n.unique_id')
        .where('cv.id', '=', id)
        .where((eb) =>
          eb.or([eb('cv.workspace_id', 'is', null), eb('cv.workspace_id', '=', workspace ?? null)]),
        )
        .executeTakeFirst()
      return row ? normaliseUuid(String(row.unique_id)) : undefined
    },
  }
}

/**
 * A user's languages, their groups' start nodes per tree (story 339), and group
 * verbs; from the given groups instead while a session views as them (story 314).
 */
export async function loadAccess(
  db: Db,
  userId: number,
  groupKeys?: readonly string[],
): Promise<Pick<Principal, 'languages' | 'startNodes' | 'groups'>> {
  const data = await new UserRepository(db).access(userId, groupKeys)
  return {
    languages: data.languages,
    groups: data.groups,
    startNodes: {
      document: unionStartNodes(data.groupStartNodes.document),
      media: unionStartNodes(data.groupStartNodes.media),
      element: unionStartNodes(data.groupStartNodes.element),
      blueprint: unionStartNodes(data.groupStartNodes.blueprint),
    },
  }
}
