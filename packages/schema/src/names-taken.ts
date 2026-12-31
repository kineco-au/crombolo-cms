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
 * time, of whatever kind, so both are seen to before any type is saved. Pure.
 */
export function namesTaken<S extends Named>(
  stored: readonly S[],
  files: readonly Named[],
): { going: S[]; yielding: S[] } {
  const keyAt = new Map(files.map((type) => [nameOf(type), idOf(type)]))
  const kept = new Set(files.map(idOf))
  const taken = stored.filter((type) => {
    const by = keyAt.get(nameOf(type))
    return by !== undefined && by !== idOf(type)
  })
  return {
    going: taken.filter((type) => !kept.has(idOf(type))),
    yielding: taken.filter((type) => kept.has(idOf(type))),
  }
}

/** The files' data types, those the site has under another alias first: they leave a name before another is given it. Pure. */
export function renamedFirst<D extends { alias: string; key?: string | undefined }>(
  files: readonly D[],
  aliasOf: (key: string) => string | null | undefined,
): D[] {
  const renamed = new Set(
    files.filter(({ key, alias }) => {
      const was = key === undefined ? undefined : aliasOf(key.toLowerCase())
      return was !== undefined && was !== alias
    }),
  )
  return [...renamed, ...files.filter((one) => !renamed.has(one))]
}
