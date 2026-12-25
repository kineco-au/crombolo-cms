/**
 * Page types, block types, compositions and forms' types as one tree (stories 500, 522): the folders
 * of `components/content-types/`, which every kind shares, with each kind's types listed
 * together by name. Pure, so it is tested on its own.
 */
import { definitionTree } from './definition-tree-model.js'

const EDITOR = 'section/content/structure/workspace/document-type'

/** Where Content types, or a folder of it, lists what it holds. */
export const CONTENT_TYPES_PATH = 'section/content/structure/content-types'

/** Each kind, with its icon and words, and what a new type of it starts as. */
export const TYPE_KINDS = [
  { kind: 'pages', word: 'Page type', icon: 'icon-document', preset: 'page' },
  { kind: 'blocks', word: 'Block type', icon: 'icon-box', preset: 'element' },
  { kind: 'compositions', word: 'Composition', icon: 'icon-merge', preset: 'composition' },
  { kind: 'formTypes', word: 'Form', icon: 'icon-notepad', preset: 'form' },
]

/** The kinds a type may be made another of (story 510): a form's type stays one (740). */
export const CHANGEABLE_KINDS = TYPE_KINDS.filter((kind) => kind.kind !== 'formTypes')

const KIND = Object.fromEntries(TYPE_KINDS.map((kind) => [kind.kind, kind]))

/** @returns {{ kind: string, word: string, icon: string, preset: string }} */
export const kindOfType = (kind) => KIND[kind]

/** A type's kind by its key, from what the tree lists; undefined for one not listed. */
export function kindByKey(kinds, key) {
  for (const [kind, listed] of Object.entries(kinds ?? {}))
    if (listed.items?.some((item) => item.key === key)) return kind
  return undefined
}

export const typeHref = (key) => `${EDITOR}/edit/${key}`

/** A new type's editor, of the kind `preset` names, made in `folder` (story 523). */
export const newTypeHref = (preset, folder = '') =>
  `${EDITOR}/create/parent/document-type-root/null/${preset}${
    folder ? `?folder=${encodeURIComponent(folder)}` : ''
  }`

/** The kind a new type's editor address names, or undefined for another address. */
export function kindOfNewTypeHref(pathname) {
  const preset = /\/document-type\/create\/parent\/[^/]+\/[^/]+\/([^/?#]+)/.exec(pathname)?.[1]
  return TYPE_KINDS.find((kind) => kind.preset === preset)?.kind
}

/** The list's address for a folder, or for Content types when there is none. */
export const contentTypesHref = (folder = '') =>
  folder
    ? `${CONTENT_TYPES_PATH}/${folder.split('/').map(encodeURIComponent).join('/')}`
    : CONTENT_TYPES_PATH

/** The folder a list's address names: '' for Content types, undefined for another address. */
export function folderInHref(pathname) {
  const at = pathname.indexOf(CONTENT_TYPES_PATH)
  if (at === -1) return undefined
  const rest = pathname.slice(at + CONTENT_TYPES_PATH.length)
  if (rest !== '' && !rest.startsWith('/')) return undefined
  return rest.split('/').filter(Boolean).map(decodeURIComponent).join('/')
}

/** Every kind's types in one tree, each with its kind, and the folders they share. */
export function contentTypeTree(kinds) {
  const items = []
  const folders = new Set()
  for (const { kind } of TYPE_KINDS) {
    const listed = kinds?.[kind] ?? { items: [], folders: [] }
    for (const item of listed.items) items.push({ ...item, kind })
    for (const folder of listed.folders) folders.add(folder)
  }
  return {
    tree: definitionTree(items, [...folders]),
    folders: [...folders].sort(),
    count: items.length,
  }
}

/**
 * The node at a folder's path, or undefined.
 * @returns {{ name: string, path: string, folders: any[], items: any[] } | undefined}
 */
export function folderNode(tree, path) {
  if (!path) return tree
  return path.split('/').reduce((node, name) => node?.folders.find((f) => f.name === name), tree)
}

/** How many types are in a folder, its folders' included. */
export const countIn = (node) =>
  node.items.length + node.folders.reduce((sum, folder) => sum + countIn(folder), 0)

/** Every type in a folder and its folders, in the tree's order: its own by name, then each folder's. */
export function typesIn(node) {
  return [...node.items, ...node.folders.flatMap(typesIn)]
}

/** The folders a type's folder is in, and its own, as `a`, `a/b`: what opens to show it. */
export function foldersTo(folder) {
  const parts = (folder ?? '').split('/').filter(Boolean)
  return parts.map((_, n) => parts.slice(0, n + 1).join('/'))
}

/** Where a type may go: every other folder, the top first. None for one that cannot move. */
export function moveTargets(item, folders) {
  if (!item.movable) return []
  return ['', ...folders].filter((folder) => folder !== (item.folder ?? ''))
}

/**
 * What a folder's form sends: a new folder in `path`, or `path` given a new name where it is.
 */
export function folderNamed(verb, path, name) {
  if (verb === 'new') return { method: 'POST', body: { path: path ? `${path}/${name}` : name } }
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return { method: 'PUT', body: { from: path, to: parent ? `${parent}/${name}` : name } }
}

/** The same for a folder of types: folders are shared by every kind, so any kind names them. */
export function folderChange(verb, path, name, kind = 'pages') {
  const { method, body } = folderNamed(verb, path, name)
  return { method, body: { kind, ...body } }
}

/**
 * Story 525: media types, member types and data types, each a row of Components with its
 * own folders on disk, after the site's own a Built in folder of what ships.
 */
export const DEFINITION_ROWS = {
  media: { label: 'Media types', noun: 'media type', icon: 'icon-picture', entity: 'media-type' },
  // Story 633: in Members, beside the people they describe.
  member: {
    label: 'Member types',
    noun: 'member type',
    icon: 'icon-users',
    entity: 'member-type',
    editor: 'section/member-management/workspace',
  },
  data: { label: 'Data types', noun: 'data type', icon: 'icon-autofill', entity: 'data-type' },
}

/** The folder that holds what ships, last in each row. */
export const BUILT_IN = 'Built in'

const ROW_EDITOR = 'section/content/structure/workspace'

/** Where a row's type opens, unless the row's manifest says another place (`meta.editor`). */
const editorOf = (of, editor) => editor ?? DEFINITION_ROWS[of].editor ?? ROW_EDITOR

export const rowItemHref = (of, key, editor) =>
  `${editorOf(of, editor)}/${DEFINITION_ROWS[of].entity}/edit/${key}`

/** A new type of a row, made in `folder`, which its save carries to the server. */
export function newRowItemHref(of, folder = '', editor = undefined) {
  const { entity } = DEFINITION_ROWS[of]
  return `${editorOf(of, editor)}/${entity}/create/parent/${entity}-root/null${
    folder ? `?folder=${encodeURIComponent(folder)}` : ''
  }`
}

/** A row as the tree draws it: the site's own in their folders, what ships, and the count of both. */
export function definitionRowTree(row) {
  const items = row?.items ?? []
  const builtIns = [...(row?.builtIns ?? [])].sort((a, b) => a.name.localeCompare(b.name))
  return {
    tree: definitionTree(items, row?.folders ?? []),
    folders: [...(row?.folders ?? [])].sort(),
    builtIns,
    count: items.length + builtIns.length,
  }
}
