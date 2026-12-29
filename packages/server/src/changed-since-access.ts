/** Who may take what was changed since a time (stories 908, 986): it must be theirs to open where it is, and where it was. */
import type { ChangeKind, Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import { type ChangedSince, type Db, inChunks, NodeRepository, nodePlaces } from '@crombolo/data'
import { closedAmong, KIND_OF, mayOpenAt } from './workspaces.ts'

/** What of it someone may not open, by name. */
export async function closedSince(
  db: Db,
  principal: Principal,
  keys: Iterable<string>,
  { stood, deleted, logged }: Pick<ChangedSince, 'stood' | 'deleted' | 'logged'>,
): Promise<string[]> {
  if (principal.isAdmin) return []
  const placed = new Map(
    [...stood].flatMap(([key, { parentKey, trashed }]) =>
      parentKey === undefined || trashed ? [] : [[key, parentKey] as const],
    ),
  )
  const nodes = new NodeRepository(db)
  const chains = new Map<string, readonly string[]>()
  const kinds = new Map<string, ChangeKind>()
  const names = new Map<string, string>()
  for (const some of inChunks(
    new Set([...placed].flat().flatMap((key) => (key ? [normaliseUuid(key)] : []))),
  )) {
    const rows = await nodes.byKeys(some)
    const places = await nodePlaces(db, rows)
    for (const row of rows) {
      const key = normaliseUuid(row.key)
      chains.set(key, places.get(row.id)?.chain ?? [])
      const kind = row.objectType ? KIND_OF[row.objectType] : undefined
      if (kind) kinds.set(key, kind)
      names.set(key, row.text ?? '')
    }
  }
  /** A parent's ancestors then itself; one deleted since is read from what was kept of it. */
  const chainOf = (parent: string | null, seen: readonly string[] = []): readonly string[] => {
    const key = parent && normaliseUuid(parent)
    if (!key || seen.includes(key)) return []
    return chains.get(key) ?? [...chainOf(deleted.get(key)?.parentKey ?? null, [...seen, key]), key]
  }
  const away = [...placed].flatMap(([key, parent]) => {
    const kind = kinds.get(key) ?? (deleted.get(key)?.kind as ChangeKind | undefined) ?? 'document'
    return mayOpenAt(principal, { kind, chain: [...chainOf(parent), key], trashed: false })
      ? []
      : [names.get(key) || deleted.get(key)?.variants[0]?.name || logged.get(key)?.name || key]
  })
  return [...new Set([...(await closedAmong(db, principal, keys, placed)), ...away])]
}
