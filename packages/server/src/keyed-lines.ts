/** Story 544: files of keyed lines, a line per item, merged three ways by item. */

/** One item of a file: its key and what it holds. */
export type KeyedItem = { key: string } & Record<string, unknown>

/** The items a file holds, by key; a line that is not one is left out. Pure. */
export function readKeyedLines(text: string | null): Map<string, KeyedItem> {
  const out = new Map<string, KeyedItem>()
  for (const line of (text ?? '').split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line) as KeyedItem
      if (item && typeof item.key === 'string' && item.key) out.set(item.key, item)
    } catch {}
  }
  return out
}

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value as object)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    )
  return value
}

/** The items as a file holds them: a line each, by key, its fields in name order. Pure. */
export function writeKeyedLines(items: Iterable<KeyedItem>): string {
  return [...items]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((item) => `${JSON.stringify(sortKeys(item))}\n`)
    .join('')
}

/** Three ways by item: each as one side changed it; null where both changed one differently. Pure. */
export function mergeKeyedLines(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  options: { prefer?: 'mine' } = {},
): { text: string } | null {
  const line = (text: string | null) =>
    new Map([...readKeyedLines(text)].map(([k, v]) => [k, JSON.stringify(sortKeys(v))]))
  const b = line(base)
  const m = line(mine)
  const t = line(theirs)
  const out: KeyedItem[] = []
  for (const key of new Set([...b.keys(), ...m.keys(), ...t.keys()])) {
    const was = b.get(key)
    const ours = m.get(key)
    const other = t.get(key)
    let kept: string | undefined
    if (ours === other) kept = ours
    else if (ours === was) kept = other
    else if (other === was) kept = ours
    else if (options.prefer === 'mine') kept = ours
    else return null
    if (kept) out.push(JSON.parse(kept) as KeyedItem)
  }
  return { text: writeKeyedLines(out) }
}

/** The keys both sides changed differently since `base`. Pure. */
export function keyedConflicts(
  base: string | null,
  mine: string | null,
  theirs: string | null,
): string[] {
  const line = (text: string | null) =>
    new Map([...readKeyedLines(text)].map(([k, v]) => [k, JSON.stringify(sortKeys(v))]))
  const b = line(base)
  const m = line(mine)
  const t = line(theirs)
  return [...new Set([...m.keys(), ...t.keys()])].filter((key) => {
    const was = b.get(key)
    const ours = m.get(key)
    const other = t.get(key)
    return ours !== other && ours !== was && other !== was
  })
}

/** What changed between two texts, item by item. Pure. */
export function keyedChanges(
  before: string | null,
  after: string | null,
): { put: KeyedItem[]; gone: KeyedItem[] } {
  const was = readKeyedLines(before)
  const now = readKeyedLines(after)
  const put = [...now.values()].filter(
    (item) => JSON.stringify(sortKeys(item)) !== JSON.stringify(sortKeys(was.get(item.key))),
  )
  const gone = [...was.values()].filter((item) => !now.has(item.key))
  return { put, gone }
}
