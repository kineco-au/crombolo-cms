/**
 * References, shaped for the wire. The client discriminates the list by
 * `$type`, so a referencing node becomes a document, a media item, or the
 * default shape when it is neither.
 */
import { type Principal, type ReferencePort, withWithheld } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import { type Db, NodeRepository, ReferenceRepository, type ReferencingNode } from '@crombolo/data'
import { opensEverything } from '../content-commands/reach.ts'
import { HIDDEN_ITEM, openable, openableNodes } from '../openable.ts'
import { currentWorkspace } from '../workspaces.ts'

const ALL = Number.MAX_SAFE_INTEGER

function toReference(node: ReferencingNode): unknown {
  const type = {
    id: node.contentTypeKey ?? node.key,
    icon: node.contentTypeIcon,
    alias: node.contentTypeAlias,
    name: node.contentTypeAlias,
  }
  if (node.objectType === ObjectTypes.Document)
    return {
      $type: 'DocumentReferenceResponseModel',
      id: node.key,
      name: node.name,
      published: node.published,
      documentType: type,
      // Invariant until a reference needs to name the culture it came from.
      variants: [
        {
          id: node.key,
          name: node.name ?? '',
          culture: null,
          state: node.published ? 'Published' : 'Draft',
          flags: [],
        },
      ],
    }
  if (node.objectType === ObjectTypes.Media)
    return {
      $type: 'MediaReferenceResponseModel',
      id: node.key,
      name: node.name,
      mediaType: type,
    }
  return {
    $type: 'DefaultReferenceResponseModel',
    id: node.key,
    name: node.name,
    type: node.contentTypeAlias,
    icon: node.contentTypeIcon,
  }
}

const withheld = (id: string) => ({
  $type: 'DefaultReferenceResponseModel',
  id,
  name: HIDDEN_ITEM,
  type: null,
  icon: 'icon-lock',
})

export function createReferencePort(db: Db): ReferencePort {
  const references = () => new ReferenceRepository(db, { workspace: currentWorkspace()?.id })
  const shown = async (
    found: (skip: number, take: number) => Promise<{ total: number; items: ReferencingNode[] }>,
    paging: { skip: number; take: number },
    person: Principal | undefined,
  ) => {
    if (!person || opensEverything(person)) {
      const { total, items } = await found(paging.skip, paging.take)
      return { total, items: items.map(toReference) }
    }
    const { total, items } = await found(0, ALL)
    const theirs = await openable(db, person, items, currentWorkspace()?.id)
    return withWithheld(theirs, total, paging, toReference, withheld)
  }
  const binTypes = {
    Document: ObjectTypes.Document,
    Media: ObjectTypes.Media,
    Element: ObjectTypes.Element,
  } as const
  return {
    recycleBinReferencedBy: (area, paging, person) =>
      shown(
        (skip, take) => references().referencingRecycleBin(binTypes[area], skip, take),
        paging,
        person,
      ),
    referencedBy: (key, paging, person) =>
      shown((skip, take) => references().referencedBy(key, skip, take), paging, person),
    async referencedDescendants(key, paging, person) {
      if (!person || opensEverything(person)) {
        const { total, items } = await references().referencedDescendants(
          key,
          paging.skip,
          paging.take,
        )
        return { total, items: items.map((id) => ({ id })) }
      }
      const { total, items } = await references().referencedDescendants(key, 0, ALL)
      const workspace = currentWorkspace()?.id
      const rows = await new NodeRepository(db, { workspace }).byKeys(items)
      const may = await openableNodes(db, person, rows, workspace)
      const theirs = rows.filter((row) => may.has(row.id)).map((row) => row.key)
      const item = (id: string) => ({ id })
      return withWithheld(theirs, total, paging, item, item)
    },
    async areReferenced(keys, paging) {
      const result = await references().areReferenced(keys, paging.skip, paging.take)
      return { total: result.total, items: result.items.map((id) => ({ id })) }
    },
  }
}
