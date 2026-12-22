/**
 * The name a page takes beside others (story 739): its own, or a free one, "Team (1)", where a
 * page at the same place has it. A name is in a language, and one in no language is every
 * language's. Pure. docs/architecture.md, "A page's name beside others".
 */

/** A page's name, in a language or, with null, in none. */
export interface Named {
  culture: string | null
  name: string
}

/** A name a page asked for and could not have, and the one it has. */
export interface NameTaken extends Named {
  key: string
  asked: string
}

/** A page directly below another, or at the top level. */
export interface PageBelow {
  key: string
  parentId: number
  names: Named[]
}

/** A page made, renamed or moved to a place, and which of its names that gave it. */
export interface Arrival {
  key: string
  parentKey: string | null
  names: readonly Named[]
  gave?: (name: Named) => boolean
}

const plain = (text: string) => text.toLowerCase()
const code = (culture: string | null) => (culture ?? '').toLowerCase()

/** A page's name in a language, if it has one there. */
export const nameIn = (names: readonly Named[], culture: string | null): string | undefined =>
  names.find((n) => code(n.culture) === code(culture))?.name

/** The names of pages at one place, for whether another there may have one. */
export class NamesThere {
  readonly #any = new Set<string>()
  readonly #none = new Set<string>()
  readonly #in = new Map<string, Set<string>>()

  constructor(pages: Iterable<readonly Named[]> = []) {
    for (const names of pages) this.add(names)
  }

  add(names: readonly Named[]): void {
    for (const { culture, name } of names) {
      this.#any.add(plain(name))
      if (culture === null) this.#none.add(plain(name))
      else this.#in.set(code(culture), (this.#in.get(code(culture)) ?? new Set()).add(plain(name)))
    }
  }

  /** Whether a page there has it: in the language, or in none, which is every language's. */
  has({ culture, name }: Named): boolean {
    return culture === null
      ? this.#any.has(plain(name))
      : this.#none.has(plain(name)) || this.#in.get(code(culture))?.has(plain(name)) === true
  }
}

/** `name`, or the first of `name (1)`, `name (2)`… that is not taken. */
export function uniqueName(name: string, taken: (name: string) => boolean): string {
  let free = name
  for (let n = 1; taken(free); n++) free = `${name} (${n})`
  return free
}

/** `names` with a free one for each that `there` has, which none of `others` asks for either. */
export const freeNames = <N extends Named>(
  names: readonly N[],
  there: (name: Named) => boolean,
  others: (name: Named) => boolean = () => false,
  gave: (name: Named) => boolean = () => true,
): N[] =>
  names.map((each) => {
    if (!each.name.trim() || !gave(each) || !there(each)) return each
    const { culture } = each
    return {
      ...each,
      name: uniqueName(each.name, (name) => there({ culture, name }) || others({ culture, name })),
    }
  })

/** Each name `asked` that a page has another in place of. */
export const namesTaken = (
  key: string,
  asked: readonly Named[],
  given: readonly Named[],
): NameTaken[] =>
  asked.flatMap(({ culture, name }) => {
    const has = nameIn(given, culture)
    return has === undefined || has === name ? [] : [{ key, culture, asked: name, name: has }]
  })

/**
 * The names of pages arriving at once, each beside those `there` already and those before it.
 * Two of `together` that share a name keep it, as they had it where they came from.
 */
export function namesOnArrival(
  arrivals: readonly Arrival[],
  there: (parentKey: string | null) => Iterable<readonly Named[]>,
  together: ReadonlySet<string> = new Set(),
): Map<string, Named[]> {
  const out = new Map<string, Named[]>()
  const at = new Map<string | null, Arrival[]>()
  for (const page of arrivals) {
    const beside = at.get(page.parentKey)
    if (beside) beside.push(page)
    else at.set(page.parentKey, [page])
  }
  for (const [parentKey, pages] of at) {
    const siblings = new NamesThere(there(parentKey))
    const fellows = new NamesThere()
    const asked = new NamesThere(pages.map((page) => page.names))
    for (const page of pages) {
      const kept = together.has(page.key)
      const names = freeNames(
        page.names,
        (name) => siblings.has(name) || (!kept && fellows.has(name)),
        (name) => asked.has(name) || fellows.has(name),
        page.gave,
      )
      out.set(page.key, names)
      if (kept) fellows.add(names)
      else siblings.add(names)
    }
  }
  return out
}

/** What a person is told of a name taken. */
export const nameTakenWords = ({ culture, asked, name }: NameTaken): string =>
  `There is already a page called "${asked}" there${culture ? ` in ${culture}` : ''}, so this one is called "${name}".`
