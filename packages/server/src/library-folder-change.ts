/**
 * Story 930: a Library folder in a recorded change. It has no versions, so the change keeps its
 * name and place, in the shape it keeps a deleted page in. docs/changes.md, "Reverting a change".
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type Db,
  FolderRepository,
  NodeRepository,
  type NodeRow,
  type TransferChange,
  TransferRunRepository,
} from '@crombolo/data'

/** The kind a run records a folder of the Library as. */
export const LIBRARY_FOLDER = 'element-folder'

/** A folder as a change that deleted it keeps it. */
export const asRemovedFolder = (folder: {
  key: string
  name: string
  parentKey: string | null
}) => ({
  key: folder.key,
  parentKey: folder.parentKey,
  isTrashed: false,
  variants: [{ culture: null, segment: null, name: folder.name }],
  values: [],
})

export interface UndoFolder {
  key: string
  name: string
  node: NodeRow | undefined
  parentKey: string | null
  /** The change took it out of the recycle bin: undoing it puts it back there. */
  goes: boolean
}

/** Whether a change's row is a folder it deleted, or an undo of that brought back. */
export const isFolderTaken = (row: Pick<TransferChange, 'kind' | 'action'>): boolean =>
  row.kind === LIBRARY_FOLDER && (row.action === 'recycle' || row.action === 'unrecycle')

const foldersOf = (db: Db) =>
  new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)

/** The Library folders a change took, outermost first. `kept` answers what it kept of one. */
export async function foldersTaken(
  db: Db,
  rows: readonly TransferChange[],
  kept: (key: string) => { parentKey: string | null; name: string } | undefined,
): Promise<UndoFolder[]> {
  const nodes = new NodeRepository(db)
  const out: UndoFolder[] = []
  for (const row of [...rows].reverse()) {
    if (!isFolderTaken(row)) continue
    const key = normaliseUuid(row.nodeKey)
    const node = await nodes.byKey(key)
    const was = kept(key)
    if (!node && !was) continue
    const parent = node && !node.trashed ? await foldersOf(db).byKey(key) : was
    out.push({
      key,
      name: node?.text ?? was?.name ?? key,
      node,
      parentKey: parent?.parentKey ?? null,
      goes: row.action === 'unrecycle',
    })
  }
  return out
}

/** Those deleted for good since, made again where they were, before what was in them. */
export async function foldersRemade(
  tx: Db,
  folders: readonly UndoFolder[],
  runId: string,
): Promise<void> {
  for (const { key, name, node, parentKey, goes } of folders) {
    if (node || goes) continue
    await foldersOf(tx).create({ key, name, parentKey })
    await new TransferRunRepository(tx).record({
      runId,
      nodeKey: key,
      kind: LIBRARY_FOLDER,
      action: 'unrecycle',
      beforeEventId: null,
      beforePublishedEventId: null,
      eventId: null,
    })
  }
}

/** Whether a folder still stands as the change left it, and what it goes back into does. */
export async function folderStands(
  db: Db,
  folder: UndoFolder,
  comingBack: ReadonlySet<string>,
): Promise<boolean> {
  if (folder.goes) return folder.node !== undefined && !folder.node.trashed
  if (folder.node && !folder.node.trashed) return false
  if (!folder.parentKey || comingBack.has(folder.parentKey)) return true
  const parent = await new NodeRepository(db).byKey(folder.parentKey)
  return parent !== undefined && !parent.trashed
}
