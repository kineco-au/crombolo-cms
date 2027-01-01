/** Story 1119: what a change deleted from the recycle bin, put back there as its undo is published. */
import type { Principal } from '@crombolo/api-management/domain'
import { filesOfVersions } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type BinBack,
  ChangeRepository,
  ChangeSourceRepository,
  type Db,
  NodeRepository,
} from '@crombolo/data'
import { backInBin, placesBack, readUndo, withoutTypeless } from './change-undo.ts'
import { type HoldsFile, type Left, leftSaid } from './change-undo-below.ts'

/**
 * Those the undo said go back that don't after all, with why: nothing is said of one in the bin
 * already. `standing`: whether each that is on the site is in the bin. Pure.
 */
export function leftOutOfBin(
  wanted: ReadonlyArray<Pick<BinBack, 'key' | 'name'>>,
  due: ReadonlySet<string>,
  left: readonly Left[],
  standing: ReadonlyMap<string, boolean>,
): Left[] {
  return wanted.flatMap(({ key, name }) => {
    if (due.has(key)) return left.filter((one) => one.key === key && one.why === 'binAlone')
    const inBin = standing.get(key)
    if (inBin !== undefined) return inBin ? [] : [{ key, name, why: 'again' as const }]
    const said = left.filter((one) => one.key === key)
    return said.length > 0 ? said : [{ key, name, why: 'deleted' as const }]
  })
}

/** The kept files of what the undos these workspaces are give back at their publish. */
export async function undoneFiles(
  db: Db,
  workspaces: ReadonlyArray<{ id: number }>,
): Promise<string[]> {
  const sources = new ChangeSourceRepository(db)
  const out = new Set<string>()
  for (const { id } of workspaces) {
    const { versions, binned } = await sources.givenBackBy(id)
    for (const src of [
      ...versions.flatMap((one) => filesOfVersions(one.versions)),
      ...binned.flatMap(({ files }) => files),
    ])
      out.add(src)
  }
  return [...out]
}

/**
 * Asks the store, before the publish's transaction, for what `putBackInBin` asks of it in there:
 * `holds` keeps each answer.
 */
export async function askOfBinned(
  db: Db,
  workspaces: ReadonlyArray<{ id: number }>,
  principal: Principal,
  holds: HoldsFile,
): Promise<void> {
  const sources = new ChangeSourceRepository(db)
  for (const { id } of workspaces) {
    const undoes = (await sources.binnedBy(id))?.undoes
    const undone = undoes && (await new ChangeRepository(db).byId(undoes))
    if (undone) await readUndo(db, undone, principal, holds)
  }
}

/** Puts them there on the publish's transaction, as part of its change; answers what is said. */
export async function putBackInBin(
  tx: Db,
  { undoes, binned, runId }: { undoes: string; binned: readonly BinBack[]; runId: string },
  principal: Principal,
  holds: HoldsFile,
): Promise<string[]> {
  const changes = new ChangeRepository(tx)
  const undone = await changes.byId(undoes)
  if (!undone) return leftSaid(leftOutOfBin(binned, new Set(), [], new Map()), true)
  const undo = await readUndo(tx, undone, principal, holds)
  await withoutTypeless(tx, undo)
  const wanted = new Set(binned.map(({ key }) => key))
  const pages = undo.pages.filter((page) => backInBin(page) && wanted.has(page.key))
  const due = new Set(pages.map(({ key }) => key))
  const nodes = new NodeRepository(tx)
  for (const page of pages) {
    if (!page.binnedIn || due.has(page.binnedIn)) continue
    if ((await nodes.byKey(page.binnedIn))?.trashed) continue
    delete page.binnedIn
    undo.left.push({ key: page.key, name: page.name, why: 'binAlone' })
  }
  const standing = new Map(
    (await nodes.byKeys([...wanted].filter((key) => !due.has(key)))).map((node) => [
      normaliseUuid(node.key),
      node.trashed,
    ]),
  )
  if (pages.length > 0)
    await changes.items(
      runId,
      await placesBack(tx, { ...undo, pages, folders: [], orders: [] }).rest(runId),
    )
  return leftSaid(leftOutOfBin(binned, due, undo.left, standing), true)
}
