/**
 * Story 1078: the Library folders a change of another site put in the recycle bin, put in this one's
 * once what the change bins is there. docs/changes.md, "Library folders".
 */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  type ChangeItemInput,
  type Db,
  type DocumentRepository,
  FolderRepository,
  keptFolder,
  type NodeRepository,
  type NodeRow,
} from '@crombolo/data'

const LIBRARY = [ObjectTypes.ElementContainer, ObjectTypes.Element]

export const folderStaysWords = (name: string): string =>
  `The folder "${name}" stays, as something else is in it.`

export interface FolderToBin {
  key: string
  name: string
  parentKey: string | null
  /** Everything in it, at any depth, by key. */
  inside: readonly string[]
}

/**
 * Which folders go to the recycle bin: those with nothing in them but each other and what `goes`
 * besides. `tops` are the ones that take the rest along. Pure.
 */
export function foldersGoing<T extends FolderToBin>(
  folders: readonly T[],
  goes: ReadonlySet<string> = new Set(),
): { going: T[]; tops: T[]; stays: T[] } {
  const own = new Set([...folders.map(({ key }) => key), ...goes])
  const going = folders.filter(({ inside }) => inside.every((key) => own.has(key)))
  const keys = new Set(going.map(({ key }) => key))
  return {
    going,
    tops: going.filter(({ parentKey }) => parentKey === null || !keys.has(parentKey)),
    stays: folders.filter(({ key }) => !keys.has(key)),
  }
}

/** The folders with what a workspace makes in them, or moves into them, among what is in them. Pure. */
export const withArriving = <T extends FolderToBin>(
  folders: readonly T[],
  arriving: ReadonlyArray<{ key: string; parentKey: string }>,
): T[] =>
  folders.map((folder) => ({
    ...folder,
    inside: [
      ...folder.inside,
      ...arriving
        .filter(({ parentKey }) => parentKey === folder.key || folder.inside.includes(parentKey))
        .map(({ key }) => key),
    ],
  }))

/** Those of Main's that are not in the recycle bin already, outermost first, with what is in them. */
export async function foldersToBin(
  nodes: NodeRepository,
  keys: Iterable<string>,
): Promise<Array<FolderToBin & { level: number }>> {
  const out: Array<FolderToBin & { level: number }> = []
  for (const key of new Set([...keys].map(normaliseUuid))) {
    const node: NodeRow | undefined = await nodes.byKey(key)
    if (node?.objectType !== ObjectTypes.ElementContainer || node.trashed) continue
    const parent = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
    out.push({
      key,
      name: node.text ?? key,
      parentKey: parent ? normaliseUuid(parent.key) : null,
      inside: (await nodes.descendants(node, LIBRARY)).map((one) => normaliseUuid(one.key)),
      level: node.level,
    })
  }
  return out.sort((a, b) => a.level - b.level)
}

interface Taken {
  key: string
  kind: string
  action: string
}

/** The items the change binned out of these folders, each with the folder it was in. Pure. */
export function binnedOutOf(
  folders: ReadonlySet<string>,
  taken: readonly Taken[],
  kept: ReadonlyArray<Pick<ChangeItemInput, 'path' | 'before'>>,
): Array<{ key: string; parentKey: string }> {
  const items = new Set(
    taken.flatMap(({ key, kind, action }) =>
      kind === 'element' && action === 'recycle' ? [normaliseUuid(key)] : [],
    ),
  )
  return kept.flatMap(({ path, before }) => {
    const key = path.slice(path.lastIndexOf('/') + 1)
    if (!before || !path.startsWith('pages/') || !items.has(key)) return []
    const parentKey = (JSON.parse(before) as { parentKey: string | null }).parentKey
    const within = parentKey && normaliseUuid(parentKey)
    return within && folders.has(within) ? [{ key, parentKey: within }] : []
  })
}

/** Puts them there, and what the change binned out of them back in them. Answers what it did. */
export async function binFolders(
  shared: DocumentRepository,
  tx: Db,
  keys: Iterable<string>,
  change: { pages: readonly Taken[]; items: readonly ChangeItemInput[] },
): Promise<{ binned: FolderToBin[]; items: ChangeItemInput[]; stays: FolderToBin[] }> {
  const library = shared.ofKind('element')
  const { going, tops, stays } = foldersGoing(await foldersToBin(library.nodes, keys))
  const folders = new FolderRepository(tx, ObjectTypes.ElementContainer, ObjectTypes.Element)
  for (const { key } of tops) await folders.toRecycleBin(key, SystemNodes.ElementRecycleBin)
  const within = new Set(going.map(({ key }) => key))
  for (const item of binnedOutOf(within, change.pages, change.items))
    await library.backInBin(item.key, item.parentKey)
  // Deepest first, as a run records the folders it takes.
  return { binned: [...going].reverse(), items: going.map(keptFolder), stays }
}
