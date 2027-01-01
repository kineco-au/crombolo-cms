/**
 * Story 1273: what keeps a Library folder from being deleted: an item in it that something outside
 * uses. docs/changes.md, "Deleting a Library folder is a change".
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import { type Db, NodeRepository, ReferenceRepository, type WorkspacePending } from '@crombolo/data'
import type { MergeFinding } from './workspace-merge.ts'

/** Something named to whoever may open it, by its node. */
interface Named {
  id: number
  name: string
}

/** An item in the folder, and what uses it from outside. */
export interface ItemInUse extends Named {
  by: readonly Named[]
}

/** Of these nodes, those whoever is told may open. */
export type MayOpen = (ids: readonly number[]) => Promise<ReadonlySet<number>>

const NAMED = 3
const quoted = (name: string) => `"${name}"`

const usedBy = (item: ItemInUse, opens: ReadonlySet<number>): string => {
  const [shown] = item.by.filter(({ id }) => opens.has(id))
  if (!shown)
    return item.by.length === 1
      ? 'an item you may not open'
      : `${item.by.length} items you may not open`
  const more = item.by.length - 1
  return more === 0 ? quoted(shown.name) : `${quoted(shown.name)} and ${more} more`
}

/** Why the folder can't be deleted, naming only what its reader may open. Pure. */
export function folderInUse(
  items: readonly ItemInUse[],
  opens: ReadonlySet<number> = new Set(),
): string | undefined {
  const [only] = items
  if (!only) return undefined
  const nameOf = (item: ItemInUse, otherwise: string) =>
    opens.has(item.id) ? quoted(item.name) : otherwise
  if (items.length === 1)
    return `This folder can't be deleted, as ${nameOf(only, 'an item')} in it is used by ${usedBy(only, opens)}.`
  // Those that can be named first, so that what is said is what can be done something about.
  const known = [...items].sort((a, b) => Number(opens.has(b.id)) - Number(opens.has(a.id)))
  const said = known.slice(0, NAMED).map((i) => `${nameOf(i, 'an item')} by ${usedBy(i, opens)}`)
  const left = items.length - said.length
  const more = left === 0 ? '' : `, and ${left} more ${left === 1 ? 'item' : 'items'}`
  return `This folder can't be deleted, as items in it are in use: ${said.join(', ')}${more}.`
}

/** Which of these items something outside them uses, as Main has it or, with one, the workspace. */
export async function itemsInUse(
  db: Db,
  items: ReadonlyArray<Named & { key: string }>,
  workspace?: number,
): Promise<ItemInUse[]> {
  const of = new Map(items.map((item) => [normaliseUuid(item.key), item]))
  const found = await new ReferenceRepository(db, { workspace }).referencedFromOutside([
    ...of.keys(),
  ])
  return found
    .flatMap(({ key, by }) => {
      const item = of.get(key)
      return item
        ? [
            {
              id: item.id,
              name: item.name,
              by: by.map(({ id, name }) => ({ id, name: name ?? '' })),
            },
          ]
        : []
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
}

/** The items of Main's in a Library folder, at any depth, and the folders, outermost first. */
export async function folderHolds(db: Db, key: string) {
  const nodes = new NodeRepository(db)
  const folder = await nodes.byKey(key)
  if (folder?.objectType !== ObjectTypes.ElementContainer || folder.trashed) return undefined
  const below = await nodes.below(folder, [ObjectTypes.ElementContainer, ObjectTypes.Element])
  const own = below.filter((node) => node.workspaceId === null)
  const isItem = (node: { objectType: string | null }) => node.objectType === ObjectTypes.Element
  return {
    folder,
    items: own.filter(isItem),
    folders: [folder, ...own.filter((node) => !isItem(node))].sort((a, b) => a.level - b.level),
  }
}

/** What stands in the way of a change that deletes a Library folder with the items in it. */
export async function folderUseFindings(
  db: Db,
  workspace: number,
  pending: readonly WorkspacePending[],
): Promise<MergeFinding[]> {
  const going = pending.filter(({ kind, key }) => kind === 'trash' && key !== null)
  const folder = going.find((one) => one.folder)
  if (!folder?.key) return []
  const items = going.filter((one) => !one.folder && one.objectKind === 'element')
  const inUse = await itemsInUse(
    db,
    items.map(({ nodeId, name, key }) => ({ id: nodeId, name, key: key as string })),
    workspace,
  )
  const says = folderInUse(inUse)
  const id = `folder-in-use:${folder.key}`
  return says ? [{ id, key: folder.key, name: folder.name, blocking: true, says, inUse }] : []
}

/** Findings as one person reads them: what is in use, and by what, named where they may open it. */
export async function folderUsesTold(
  findings: readonly MergeFinding[],
  mayOpen: MayOpen,
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  for (const { inUse, ...finding } of findings) {
    const opens =
      inUse && (await mayOpen(inUse.flatMap((item) => [item.id, ...item.by.map((b) => b.id)])))
    out.push({ ...finding, says: (inUse && folderInUse(inUse, opens)) ?? finding.says })
  }
  return out
}
