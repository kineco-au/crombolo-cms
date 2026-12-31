/** The names that definitions take from each other in one change of the files (story 1251). */

interface Named {
  key: string
  alias: string
}

const idOf = ({ key }: Named) => key.toLowerCase()
const nameOf = ({ alias }: Named) => alias.toLowerCase()

/**
 * Of the types a site has, those whose alias the files give to another: `going`, which the files no
 * longer have, and `yielding`, which they have under another alias. An alias is one type's at a
 * time, of whatever kind, so both are seen to before any type is saved. One going has the key it is
 * taken `by`, and `joins` where that one is not leaving another alias for it: a workspace's own type
 * may then be Main's of the same alias, made there meanwhile. Pure.
 */
export function namesTaken<S extends Named>(
  stored: readonly S[],
  files: readonly Named[],
): { going: Array<{ type: S; by: string; joins: boolean }>; yielding: S[] } {
  const keyAt = new Map(files.map((type) => [nameOf(type), idOf(type)]))
  const kept = new Set(files.map(idOf))
  const elsewhere = new Map(stored.map((type) => [idOf(type), nameOf(type)]))
  const taken = stored.filter((type) => {
    const by = keyAt.get(nameOf(type))
    return by !== undefined && by !== idOf(type)
  })
  return {
    going: taken.flatMap((type) => {
      const by = keyAt.get(nameOf(type))
      if (by === undefined || kept.has(idOf(type))) return []
      return [{ type, by, joins: (elsewhere.get(by) ?? nameOf(type)) === nameOf(type) }]
    }),
    yielding: taken.filter((type) => kept.has(idOf(type))),
  }
}

/**
 * The keys a site has that the files speak for: each stated, and for one that states none the
 * derived key, where the site has it. A definition put back in a file with no key is the one it was,
 * whatever has its alias now. Pure.
 */
export function keysClaimed<F extends { key?: string | undefined }>(
  files: readonly F[],
  derivedOf: (one: F) => string,
  has: (key: string) => boolean,
): Set<string> {
  return new Set(
    files.flatMap((one) => {
      const key = (one.key ?? derivedOf(one)).toLowerCase()
      return one.key || has(key) ? [key] : []
    }),
  )
}

/** The files' data types, those the site has under another alias first: they leave a name before another is given it. Pure. */
export function renamedFirst<D extends { alias: string }>(
  files: readonly D[],
  aliasNow: (one: D) => string | null | undefined,
): D[] {
  const renamed = new Set(
    files.filter((one) => {
      const was = aliasNow(one)
      return was !== undefined && was !== one.alias
    }),
  )
  return [...renamed, ...files.filter((one) => !renamed.has(one))]
}
