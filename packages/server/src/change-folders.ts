/**
 * Story 1078: the Library folders a change put in the recycle bin or took out of it, as its bundle
 * names them and as another site stages them. docs/changes.md, "Library folders".
 */
import { folderStaysWords, foldersGoing, foldersToBin } from '@crombolo/content'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  BINS,
  type Db,
  NodeRepository,
  type PagePlace,
  type RemovedItem,
  type StagedChange,
  type TransferChange,
  type Workspace,
  type WorkspacePending,
  WorkspaceRepository,
} from '@crombolo/data'
import type { ChangeBundle, ChangeFolder } from '@crombolo/transfer'
import { LIBRARY_FOLDER } from './library-folder-change.ts'

export interface FoldersMoved {
  foldersBinned: ChangeFolder[]
  foldersRestored: ChangeFolder[]
}

/** Folders with each after the one it is in, where that is among them. Pure. */
export function outermostFirst<T extends { key: string; parentKey: string | null }>(
  folders: readonly T[],
): T[] {
  const by = new Map(folders.map((folder) => [folder.key, folder]))
  const depth = ({ parentKey }: T): number => {
    let n = 0
    for (let at = parentKey; at && n <= by.size; n++) {
      const above = by.get(at)
      if (!above) break
      at = above.parentKey
    }
    return n
  }
  return [...folders].sort((a, b) => depth(a) - depth(b))
}

/** What a recorded change did to the Library's folders, with where each was or is. */
export async function foldersMoved(
  db: Db,
  rows: readonly TransferChange[],
  removed: ReadonlyMap<string, RemovedItem>,
  places: ReadonlyMap<string, { after: PagePlace }>,
): Promise<FoldersMoved> {
  const nodes = new NodeRepository(db)
  const of = async (action: TransferChange['action']) => {
    const out: ChangeFolder[] = []
    for (const row of rows) {
      if (row.kind !== LIBRARY_FOLDER || row.action !== action) continue
      const key = normaliseUuid(row.nodeKey)
      const node = await nodes.byKey(key)
      const was = removed.get(key)
      const name = node?.text ?? was?.variants[0]?.name
      if (name === undefined || name === null) continue
      const above = node && node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
      const place = action === 'unrecycle' ? places.get(key)?.after : was
      const parentKey = place ? place.parentKey : (above?.key ?? null)
      out.push({
        key,
        kind: 'element',
        name,
        parentKey: parentKey && normaliseUuid(parentKey),
      })
    }
    return outermostFirst(out)
  }
  return { foldersBinned: await of('recycle'), foldersRestored: await of('unrecycle') }
}

/** What an open workspace will do to them once it is published. */
export async function foldersStaged(
  db: Db,
  workspace: Workspace,
  pendings: readonly WorkspacePending[],
): Promise<FoldersMoved> {
  const nodes = new NodeRepository(db)
  const foldersRestored: ChangeFolder[] = []
  for (const { kind, key, nodeId, baseParentId, targetParentId } of pendings) {
    if (kind !== 'move' || key === null || !BINS.includes(baseParentId ?? 0)) continue
    const node = await nodes.byId(nodeId)
    if (node?.objectType !== ObjectTypes.ElementContainer) continue
    const target = targetParentId === null ? undefined : await nodes.byId(targetParentId)
    foldersRestored.push({
      key: normaliseUuid(key),
      kind: 'element',
      name: node.text ?? '',
      parentKey: target?.objectType === node.objectType ? normaliseUuid(target.key) : null,
    })
  }
  const waiting: ChangeFolder[] = []
  for (const { kind, key, nodeId } of pendings) {
    const node = kind === 'trash' && key !== null ? await nodes.byId(nodeId) : undefined
    if (node?.objectType !== ObjectTypes.ElementContainer || node.trashed) continue
    const above = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
    waiting.push({
      key: normaliseUuid(node.key),
      kind: 'element',
      name: node.text ?? '',
      parentKey: above ? normaliseUuid(above.key) : null,
    })
  }
  const staged = (workspace.stagedChanges ?? []).flatMap(({ foldersBinned = [] }) =>
    foldersBinned.map(
      ({ key, name, parentKey }): ChangeFolder => ({ key, kind: 'element', name, parentKey }),
    ),
  )
  return {
    foldersBinned: [...staged, ...outermostFirst(waiting)],
    foldersRestored: outermostFirst(foldersRestored),
  }
}

/** Where a folder that is taken out of the bin goes here, or what is in the way. Pure. */
export function folderOutTo(
  name: string,
  parent: 'none' | 'here' | 'binned' | 'missing',
): { into?: true; conflict?: string; note?: string } {
  if (parent === 'here') return { into: true }
  if (parent === 'binned')
    return {
      conflict: `"${name}" is in the recycle bin here, and so is the folder it belongs in.`,
    }
  if (parent === 'missing')
    return { note: `The folder "${name}" goes at the top, as the one it was in isn’t here.` }
  return {}
}

interface Saying {
  conflict: (item: string, says: string) => void
  note: (item: string, says: string) => void
}

type Binned = NonNullable<StagedChange['foldersBinned']>

/**
 * Stages those it took out of the bin, before what was in them. `earlier` are those that changes
 * staged before it put there: what went with one stays with it.
 */
export async function stageFoldersOut(
  db: Db,
  workspace: Workspace,
  change: ChangeBundle,
  earlier: Readonly<Binned>,
  { conflict, note }: Saying,
): Promise<void> {
  const nodes = new NodeRepository(db)
  const workspaces = new WorkspaceRepository(db)
  const out = async (path: string) => {
    const branch = new Set(path.split(',').map(Number))
    return (await workspaces.pending(workspace.id)).some(
      ({ kind, nodeId }) => kind === 'move' && branch.has(nodeId),
    )
  }
  for (const { key, name, parentKey } of change.foldersRestored ?? []) {
    for (const item of earlier.flatMap((one) => (one.key === key ? (one.items ?? []) : []))) {
      const held = await nodes.byKey(item)
      if (held) await workspaces.takeOut(workspace.id, held.id, ['trash'])
    }
    const node = await nodes.byKey(key)
    if (node?.objectType !== ObjectTypes.ElementContainer || !node.trashed) continue
    if (await out(node.path)) continue
    const parent = parentKey ? await nodes.byKey(parentKey) : undefined
    const stands = !parentKey
      ? 'none'
      : !parent
        ? 'missing'
        : parent.trashed && !(await out(parent.path))
          ? 'binned'
          : 'here'
    const goes = folderOutTo(name, stands)
    if (goes.conflict) {
      conflict(`"${name}"`, goes.conflict)
      continue
    }
    if (goes.note) note(key, goes.note)
    await workspaces.restoresFolder(workspace.id, node, goes.into && parent ? parent.key : null)
  }
}

/**
 * Those it put in the bin, for the publish to put in this site's, once the rest of it is staged:
 * one a change staged before it takes out stays where it is. Says which would stay as things stand.
 */
export async function stageFoldersIn(
  db: Db,
  workspace: Workspace,
  change: ChangeBundle,
  { note, filed }: Pick<Saying, 'note'> & { filed: NonNullable<StagedChange['filed']> },
): Promise<Binned> {
  const nodes = new NodeRepository(db)
  const remade = new Set(filed.flatMap(({ folders }) => folders.map(({ key }) => key)))
  for (const { key, name } of change.foldersRestored ?? [])
    if (!remade.has(key) && !(await nodes.byKey(key)))
      note(key, `The folder "${name}" isn’t here any more, so it isn’t put back.`)
  const binned = change.foldersBinned ?? []
  if (binned.length === 0) return []
  const workspaces = new WorkspaceRepository(db)
  const keep: Binned = []
  const itemsOf = (key: string) =>
    change.pages.flatMap((page) =>
      page.action === 'delete' && page.parentKey && normaliseUuid(page.parentKey) === key
        ? [normaliseUuid(page.key)]
        : [],
    )
  for (const { key, name, parentKey } of binned) {
    const node = await nodes.byKey(key)
    if (node?.objectType !== ObjectTypes.ElementContainer) continue
    if (node.trashed) await workspaces.takeOut(workspace.id, node.id, ['move'])
    else keep.push({ key, name, parentKey, items: itemsOf(normaliseUuid(key)) })
  }
  const leaving = (await workspaces.pending(workspace.id)).flatMap((p) =>
    p.key && ['trash', 'delete', 'move'].includes(p.kind) ? [normaliseUuid(p.key)] : [],
  )
  const here = await foldersToBin(
    nodes,
    keep.map(({ key }) => key),
  )
  for (const { key, name } of foldersGoing(here, new Set(leaving)).stays)
    note(key, folderStaysWords(name))
  return keep
}

/** The staged changes without the folders one staged after them takes out of the bin. Pure. */
export function withoutFoldersOut(
  staged: readonly StagedChange[],
  out: readonly Pick<ChangeFolder, 'key'>[],
): StagedChange[] {
  const back = new Set(out.map(({ key }) => normaliseUuid(key)))
  return staged.map((one) => {
    if (!one.foldersBinned?.some(({ key }) => back.has(normaliseUuid(key)))) return one
    const { foldersBinned, ...rest } = one
    const left = foldersBinned.filter(({ key }) => !back.has(normaliseUuid(key)))
    return left.length > 0 ? { ...rest, foldersBinned: left } : rest
  })
}
