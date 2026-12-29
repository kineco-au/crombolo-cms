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

export interface UndoFolder {
  key: string
  name: string
  node: NodeRow | undefined
  parentKey: string | null
  /** The change made it or took it out of the recycle bin: undoing it puts it in there. */
  goes: boolean
  made?: true
}

/** Whether a change's row is a folder it deleted, or made or brought back. */
const isFolderTaken = (row: Pick<TransferChange, 'kind' | 'action'>): boolean =>
  row.kind === LIBRARY_FOLDER && ['recycle', 'unrecycle', 'create'].includes(row.action)

/** Whether a change's row is a folder, of the Library or of blueprints. */
export const isFolderRow = ({ kind }: Pick<TransferChange, 'kind'>): boolean =>
  kind === LIBRARY_FOLDER || kind === 'blueprint-folder'

const foldersOf = (db: Db) =>
  new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)

/**
 * The Library folders a change took, outermost first, and those it made that hold nothing of
 * anybody else's now (story 1017). `kept` answers what it kept of one.
 */
export async function foldersTaken(
  db: Db,
  rows: readonly TransferChange[],
  kept: (key: string) => { parentKey: string | null; name: string } | undefined,
): Promise<UndoFolder[]> {
  const nodes = new NodeRepository(db)
  const out: UndoFolder[] = []
  const own = new Set(
    rows.flatMap((row) => (row.action === 'create' ? [normaliseUuid(row.nodeKey)] : [])),
  )
  for (const row of [...rows].reverse()) {
    if (!isFolderTaken(row)) continue
    const key = normaliseUuid(row.nodeKey)
    const node = await nodes.byKey(key)
    const was = kept(key)
    if (!node && !was) continue
    const made = row.action === 'create'
    if (made) {
      if (!node || node.trashed) continue
      const inside = await nodes.descendants(node, [
        ObjectTypes.ElementContainer,
        ObjectTypes.Element,
      ])
      if (inside.some((each) => !own.has(normaliseUuid(each.key)))) continue
    }
    const parent = node && !node.trashed ? await foldersOf(db).byKey(key) : was
    out.push({
      key,
      name: node?.text ?? was?.name ?? key,
      node,
      parentKey: parent?.parentKey ?? null,
      goes: row.action !== 'recycle',
      ...(made ? { made } : {}),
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
