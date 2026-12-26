/**
 * What stands in a list for something the person asking may not open (story 894): counted, so
 * what is in use never looks unused, and not named.
 */
const PREFIX = '00000000-0000-4000-8000-'

/** An id of nothing, its own for each place in a list. */
export const withheldId = (index: number) => `${PREFIX}${String(index).padStart(12, '0')}`

export const isWithheld = (id: string): boolean => id.startsWith(PREFIX)

/** A page of the list that starts with `theirs` and ends with a stand-in for each of the rest. */
export function withWithheld<T, U>(
  theirs: readonly T[],
  total: number,
  { skip, take }: { skip: number; take: number },
  shown: (item: T) => U,
  standIn: (id: string) => U,
): { total: number; items: U[] } {
  const items = theirs.slice(skip, skip + take).map(shown)
  for (let at = Math.max(skip, theirs.length); at < Math.min(total, skip + take); at++)
    items.push(standIn(withheldId(at)))
  return { total, items }
}
