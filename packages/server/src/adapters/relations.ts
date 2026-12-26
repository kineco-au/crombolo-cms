/** Relation types and their derived relations, shaped for the wire. */
import {
  type RelationPort,
  type RelationTypeView,
  withheldId,
} from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import {
  type Db,
  NodeRepository,
  RELATION_TYPES,
  type Relation,
  RelationRepository,
  relationTypeByKey,
} from '@crombolo/data'
import { HIDDEN_ITEM, openableNodes } from '../openable.ts'
import { currentWorkspace } from '../workspaces.ts'

/** Umbraco's friendly names for the object types a relation type joins. */
const OBJECT_TYPE_NAMES: Record<string, string> = {
  [ObjectTypes.Document]: 'Document',
  [ObjectTypes.Media]: 'Media',
  [ObjectTypes.Member]: 'Member',
  [ObjectTypes.Element]: 'Element',
  [ObjectTypes.ElementContainer]: 'Element Container',
}

const objectType = (id: string | null) => (id ? { id, name: OBJECT_TYPE_NAMES[id] ?? id } : null)

const VIEWS: readonly RelationTypeView[] = RELATION_TYPES.map((type) => ({
  id: type.key,
  alias: type.alias,
  name: type.name,
  parentObject: objectType(type.parentObjectType),
  childObject: objectType(type.childObjectType),
  isBidirectional: type.isBidirectional,
  isDependency: type.isDependency,
}))

const shown = (relation: Relation) => ({
  id: relation.key,
  relationType: { id: relation.typeKey },
  parent: { id: relation.parent.key, name: relation.parent.name },
  child: { id: relation.child.key, name: relation.child.name },
  createDate: relation.createDate.toISOString(),
  comment: null,
})

export function createRelationPort(db: Db): RelationPort {
  const relations = new RelationRepository(db)
  return {
    types: () => VIEWS,
    async relations(typeKey, paging, person) {
      const type = relationTypeByKey(typeKey)
      if (!type) return undefined
      const workspace = currentWorkspace()?.id
      if (!person) {
        const { total, items } = await relations.relations(type, paging.skip, paging.take)
        return { total, items: items.map((relation) => shown(relation)) }
      }
      const { total, items } = await relations.relations(type, 0, Number.MAX_SAFE_INTEGER)
      const rows = await new NodeRepository(db, { workspace }).byKeys([
        ...new Set(items.flatMap(({ parent, child }) => [parent.key, child.key])),
      ])
      const may = await openableNodes(db, person, rows, workspace)
      const theirs = new Set(rows.filter((row) => may.has(row.id)).map((row) => row.key))
      const end = (one: Relation['parent']) =>
        theirs.has(one.key) ? one : { key: '', name: HIDDEN_ITEM }
      const told = items
        .map((one) => ({ ...one, parent: end(one.parent), child: end(one.child) }))
        .map((one) => ({ one, hidden: Number(!one.parent.key) + Number(!one.child.key) }))
        // By the names shown, so that the order says nothing of those that aren't.
        .sort(
          (a, b) =>
            a.hidden - b.hidden ||
            (a.one.parent.name ?? '').localeCompare(b.one.parent.name ?? '') ||
            (a.one.child.name ?? '').localeCompare(b.one.child.name ?? ''),
        )
        .map(({ one, hidden }, at) => {
          const id = (key: string) => key || withheldId(at)
          return shown({
            ...one,
            key: hidden ? withheldId(at) : one.key,
            parent: { ...one.parent, key: id(one.parent.key) },
            child: { ...one.child, key: id(one.child.key) },
          })
        })
      return { total, items: told.slice(paging.skip, paging.skip + paging.take) }
    },
  }
}
