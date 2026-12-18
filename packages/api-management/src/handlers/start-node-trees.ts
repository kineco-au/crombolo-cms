/**
 * Trees as a user with start nodes sees them, as Umbraco's
 * `UserStartNodeTreeControllerBase` serves them: at the root, their start
 * nodes and the top-level ancestors of deeper ones; below a place they cannot
 * reach, only the way down to a start node. Nodes on that way are shown with
 * `noAccess`. With root access nothing is filtered.
 */
import { type DocumentTreeItem, hasPathAccess, type Page, type StartNodes } from '@crombolo/core'
import type { SkipTake } from '../ports-content.ts'

export interface TreeSource<T extends DocumentTreeItem = DocumentTreeItem> {
  treeRoot(paging: SkipTake): Promise<Page<T>>
  treeChildren(parentKey: string, paging: SkipTake): Promise<Page<T>>
  items(keys: readonly string[]): Promise<T[]>
}

export interface VisibleItem<T extends DocumentTreeItem = DocumentTreeItem> {
  item: T
  noAccess: boolean
}

const EVERYTHING: SkipTake = { skip: 0, take: 1_000_000 }
const chainOf = (item: DocumentTreeItem) => [...item.ancestorKeys, item.key]

async function startChains(start: StartNodes, source: TreeSource): Promise<string[][]> {
  return (await source.items(start.keys)).filter((i) => !i.isTrashed).map(chainOf)
}

/** Only what lies on the way to a start node; skip and take no longer apply. */
async function onTheWay<T extends DocumentTreeItem>(
  start: StartNodes,
  source: TreeSource<T>,
  items: readonly T[],
): Promise<Page<VisibleItem<T>>> {
  const chains = await startChains(start, source)
  const visible = items
    .filter((item) => chains.some((chain) => chain.includes(item.key)))
    .map((item) => ({ item, noAccess: !start.keys.includes(item.key) }))
  return { total: visible.length, items: visible }
}

const all = <T extends DocumentTreeItem>(page: Page<T>): Page<VisibleItem<T>> => ({
  total: page.total,
  items: page.items.map((item) => ({ item, noAccess: false })),
})

export async function visibleRoot<T extends DocumentTreeItem>(
  start: StartNodes,
  source: TreeSource<T>,
  paging: SkipTake,
): Promise<Page<VisibleItem<T>>> {
  if (start.root) return all(await source.treeRoot(paging))
  return onTheWay(start, source, (await source.treeRoot(EVERYTHING)).items)
}

export async function visibleChildren<T extends DocumentTreeItem>(
  start: StartNodes,
  source: TreeSource<T>,
  parentKey: string,
  paging: SkipTake,
): Promise<Page<VisibleItem<T>>> {
  if (start.root) return all(await source.treeChildren(parentKey, paging))
  const [parent] = await source.items([parentKey])
  if (parent && hasPathAccess(start, chainOf(parent), parent.isTrashed))
    return all(await source.treeChildren(parentKey, paging))
  return onTheWay(start, source, (await source.treeChildren(parentKey, EVERYTHING)).items)
}

/** A siblings window, cut down to the way to a start node when the parent is out of reach. */
export async function visibleSiblings<T extends DocumentTreeItem>(
  start: StartNodes,
  source: TreeSource<T>,
  window: { items: T[]; totalBefore: number; totalAfter: number },
): Promise<{ items: VisibleItem<T>[]; totalBefore: number; totalAfter: number }> {
  const whole = { ...window, items: window.items.map((item) => ({ item, noAccess: false })) }
  if (start.root) return whole
  const parentKey = window.items[0]?.parentKey
  if (parentKey) {
    const [parent] = await source.items([parentKey])
    if (parent && hasPathAccess(start, chainOf(parent), parent.isTrashed)) return whole
  }
  const visible = await onTheWay(start, source, window.items)
  return { items: visible.items, totalBefore: 0, totalAfter: 0 }
}

/** How far a filtered search looks before paging: past it, an editor refines the query. */
const SEARCH_WINDOW = 1_000

/**
 * A page of search results as a user may see them: under a start node, and
 * passing `allowed` (Browse, for documents). Unrestricted access pages in the
 * database; otherwise a window of the best matches is filtered, then paged.
 */
export async function visibleSearch<T extends DocumentTreeItem>(
  start: StartNodes,
  allowed: ((chain: readonly string[]) => boolean) | undefined,
  search: (paging: SkipTake) => Promise<Page<T>>,
  paging: SkipTake,
): Promise<Page<T>> {
  if (start.root && !allowed) return search(paging)
  const window = await search({ skip: 0, take: SEARCH_WINDOW })
  const visible = window.items.filter((item) => {
    const chain = chainOf(item)
    return hasPathAccess(start, chain, item.isTrashed) && (allowed?.(chain) ?? true)
  })
  return {
    total: visible.length,
    items: visible.slice(paging.skip, paging.skip + paging.take),
  }
}
