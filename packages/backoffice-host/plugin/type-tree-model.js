/**
 * Page types, block types and compositions as a tree (story 500): each kind with
 * its folders, which are the folders on disk, and its types. Pure, so it is tested
 * on its own.
 */
import { definitionTree } from './definition-tree-model.js'

const EDITOR = 'section/content/structure/workspace/document-type'

/** The three kinds, in the order they are listed, with what a new type of each starts as. */
export const TYPE_KINDS = [
  { kind: 'pages', label: 'Page types', create: 'New page type', preset: 'null' },
  { kind: 'blocks', label: 'Block types', create: 'New block type', preset: 'element' },
  { kind: 'compositions', label: 'Compositions' },
]

export const typeHref = (key) => `${EDITOR}/edit/${key}`

export const newTypeHref = (preset) => `${EDITOR}/create/parent/document-type-root/null/${preset}`

/** Each kind with its tree, from what the server lists. */
export function typeForest(kinds) {
  return TYPE_KINDS.map((kind) => {
    const listed = kinds?.[kind.kind] ?? { items: [], folders: [] }
    return { ...kind, folders: listed.folders, tree: definitionTree(listed.items, listed.folders) }
  })
}

/** Where a type may go: every other folder of its kind, the top first. None for one that cannot move. */
export function moveTargets(item, folders) {
  if (!item.movable) return []
  return ['', ...folders].filter((folder) => folder !== (item.folder ?? ''))
}

/** What a folder's form sends: a new folder in `path`, or `path` given a new name where it is. */
export function folderChange(kind, verb, path, name) {
  if (verb === 'new')
    return { method: 'POST', body: { kind, path: path ? `${path}/${name}` : name } }
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return { method: 'PUT', body: { kind, from: path, to: parent ? `${parent}/${name}` : name } }
}
