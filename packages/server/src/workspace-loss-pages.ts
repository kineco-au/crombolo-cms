/**
 * Story 842: the pages a change to the definitions takes something from, for the list its count
 * opens: those the workspace changes first, then the rest in the order they were made.
 */
import { mayDocumentAt, type Principal } from '@crombolo/api-management/domain'
import { DocumentPermissions, normaliseUuid } from '@crombolo/core'
import {
  type AffectedItem,
  type Db,
  doingIn,
  eachAffected,
  fromDbBool,
  inChunks,
  type WorkspaceDoing,
} from '@crombolo/data'
import { DOING, takenAway } from './workspace-losses.ts'

interface LosingPage extends AffectedItem {
  does: WorkspaceDoing | undefined
}

export type LosingPages = LosingPage[]

/** Why a visitor could not see a page before. */
export type NotSeen = 'down' | 'never-published' | 'in-recycle-bin'

export interface LosingPageShown {
  key: string
  name: string
  /** The pages above it, by name. */
  where: string[]
  does: WorkspaceDoing | null
  was: NotSeen | null
}

export interface LosingPagesShown {
  total: number
  /** Those of them the reader may not open, which are not listed. */
  hidden: number
  items: LosingPageShown[]
}

/** The pages one item of a plan takes something from; undefined for one that is not counted. */
export async function losingPages(
  db: Db,
  items: Parameters<typeof takenAway>[0],
  id: string,
  workspaceId: number,
): Promise<LosingPages | undefined> {
  const at = items.findIndex((item) => item.id === id)
  const taken = at < 0 ? undefined : takenAway(items)[at]
  if (!taken) return undefined
  const doingOf = await doingIn(db, workspaceId)
  const pages: LosingPage[] = []
  const [counted] = await eachAffected(
    db,
    [taken],
    (_ask, item) => {
      if (item.counts === 'pages') pages.push({ ...item, does: doingOf(item) })
    },
    workspaceId,
  )
  if (!counted) return undefined
  const order = new Map(DOING.map(([doing], n) => [doing, n]))
  const rank = (page: LosingPage) => (page.does ? (order.get(page.does) ?? 0) : DOING.length)
  return pages.sort((a, b) => rank(a) - rank(b) || a.nodeId - b.nodeId)
}

const idsIn = (path: string) =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

/** Some of them as one person may read them. */
export async function losingPagesFor(
  db: Db,
  principal: Principal,
  pages: LosingPages,
  { skip = 0, take = 100 }: { skip?: number; take?: number } = {},
): Promise<LosingPagesShown> {
  const nodes = new Map<number, { key: string; name: string; trashed: boolean }>()
  const read = async (ids: Iterable<number>) => {
    for (const some of inChunks(new Set(ids)))
      for (const row of await db.q
        .selectFrom('node')
        .select(['id', 'unique_id', 'text', 'trashed'])
        .where('id', 'in', some)
        .execute())
        nodes.set(Number(row.id), {
          key: normaliseUuid(String(row.unique_id)),
          name: String(row.text ?? ''),
          trashed: fromDbBool(row.trashed),
        })
  }
  await read(pages.flatMap((page) => idsIn(page.path)))
  const open = pages.filter((page) =>
    mayDocumentAt(
      principal,
      idsIn(page.path).flatMap((id) => nodes.get(id)?.key ?? []),
      [DocumentPermissions.Read],
    ),
  )
  const some = open.slice(skip, skip + take)
  const published = new Set<number>()
  for (const ids of inChunks(new Set(some.filter((p) => !p.live).map((p) => p.nodeId))))
    for (const row of await db.q
      .selectFrom('content_version')
      .select('node_id')
      .distinct()
      .where('node_id', 'in', ids)
      .where('kind', '=', 'publish')
      .where('workspace_id', 'is', null)
      .execute())
      published.add(Number(row.node_id))
  return {
    total: pages.length,
    hidden: pages.length - open.length,
    items: some.map((page) => {
      const node = nodes.get(page.nodeId)
      return {
        key: node?.key ?? '',
        name: node?.name ?? '',
        where: idsIn(page.path)
          .filter((id) => id !== page.nodeId)
          .map((id) => nodes.get(id)?.name ?? ''),
        does: page.does ?? null,
        was: node?.trashed
          ? 'in-recycle-bin'
          : page.live || page.does === 'new'
            ? null
            : published.has(page.nodeId)
              ? 'down'
              : 'never-published',
      }
    }),
  }
}

const MOST = 1000

/** What a list of them is asked with, `?item=<id>&skip=&take=`; a string says what is wrong. */
export function losingAsked(url: URL): { item: string; skip: number; take: number } | string {
  const item = url.searchParams.get('item')?.trim()
  const skip = Number(url.searchParams.get('skip') ?? 0)
  const take = Number(url.searchParams.get('take') ?? 100)
  if (!item) return 'Name what is to be accepted, by its id.'
  if (!Number.isInteger(skip) || skip < 0 || !Number.isInteger(take) || take < 1 || take > MOST)
    return `skip and take are whole numbers, take 1–${MOST}`
  return { item, skip, take }
}
