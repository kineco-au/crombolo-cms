/**
 * Story 930: a Library folder in a recorded change. It has no versions, so the change keeps its
 * name and place, in the shape it keeps a deleted page in. docs/changes.md, "Reverting a change".
 */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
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

/** The kind a run records a folder of blueprints as: it has no recycle bin to go to. */
const BLUEPRINT_FOLDER = 'blueprint-folder'

export interface UndoFolder {
  key: string
  /** A folder of blueprints the change made, which its undo deletes. */
  blueprints?: true
  name: string
  node: NodeRow | undefined
  parentKey: string | null
  /** The change made it or took it out of the recycle bin: undoing it puts it in there. */
  goes: boolean
  made?: true
  /** The change made it, and something else has been put in it since: it stays (story 1023). */
  stays?: true
  /** It was in the recycle bin when it was deleted, and goes back there (story 1152). */
  inBin?: true
}

/** Whether a change's row is a folder it deleted, or made or brought back. */
const isFolderTaken = (row: Pick<TransferChange, 'kind' | 'action'>): boolean =>
  (row.kind === LIBRARY_FOLDER && ['recycle', 'unrecycle', 'create'].includes(row.action)) ||
  (row.kind === BLUEPRINT_FOLDER && row.action === 'create')

/** Whether a change's row is a folder, of the Library or of blueprints. */
export const isFolderRow = ({ kind }: Pick<TransferChange, 'kind'>): boolean =>
  kind === LIBRARY_FOLDER || kind === BLUEPRINT_FOLDER

const KINDS = {
  library: [ObjectTypes.ElementContainer, ObjectTypes.Element],
  blueprints: [ObjectTypes.DocumentBlueprintContainer, ObjectTypes.DocumentBlueprint],
} as const

const foldersOf = (db: Db, kind: keyof typeof KINDS = 'library') =>
  new FolderRepository(db, KINDS[kind][0], KINDS[kind][1])

/**
 * The Library folders a change took, outermost first, and those it made (story 1017), with the
 * folders of blueprints it made (story 1302). `kept`
 * answers what it kept of one.
 */
export async function foldersTaken(
  db: Db,
  rows: readonly TransferChange[],
  kept: (key: string) => { parentKey: string | null; name: string; inBin?: boolean } | undefined,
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
    const of = row.kind === BLUEPRINT_FOLDER ? 'blueprints' : 'library'
    let stays = false
    if (made) {
      if (!node || node.trashed) continue
      const inside = await nodes.descendants(node, [...KINDS[of]])
      stays = inside.some((each) => !own.has(normaliseUuid(each.key)))
    }
    const parent = node && !node.trashed ? await foldersOf(db, of).byKey(key) : was
    out.push({
      key,
      ...(of === 'blueprints' ? { blueprints: true as const } : {}),
      name: node?.text ?? was?.name ?? key,
      node,
      parentKey: parent?.parentKey ?? null,
      goes: row.action !== 'recycle',
      ...(made ? { made } : {}),
      ...(stays ? { stays } : {}),
      ...(was?.inBin ? { inBin: true as const } : {}),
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

/** Those that were in the recycle bin back in it, once what was in them is there to go along. */
export async function foldersBackInBin(tx: Db, folders: readonly UndoFolder[]): Promise<void> {
  for (const { key, node, goes, inBin } of folders)
    if (inBin && !node && !goes)
      await foldersOf(tx).toRecycleBin(key, SystemNodes.ElementRecycleBin)
}

/** Whether a folder still stands as the change left it. */
export const folderStands = ({ goes, made, node }: UndoFolder): boolean =>
  goes ? made === true || (node !== undefined && !node.trashed) : !node || node.trashed
