/** Story 1302: what of an item is not as a change left it. docs/changes.md, "One after the other". */

/** Who may see it, its name, where it is, or anything else it says or serves. */
export type Difference = 'access' | 'name' | 'place' | 'text'

/** What was read of an item against what a change left of it. */
export interface SinceLeft {
  /** What its version changes of the one it was left at; undefined where it is that one again. */
  version: { name: boolean; text: boolean } | undefined
  /** Whether each of these is as it was. */
  served: boolean
  access: boolean
  place: boolean
}

/**
 * In the order they are said. What is served differs with its name or its text, so it counts only
 * where neither does; and a version that is another with nothing different in it counts as its text. Pure.
 */
export function differencesOf({ version, served, access, place }: SinceLeft): Difference[] {
  const text = version ? version.text || !version.name : !served
  return [
    ...(access ? [] : (['access'] as const)),
    ...(version?.name ? (['name'] as const) : []),
    ...(place ? [] : (['place'] as const)),
    ...(text ? (['text'] as const) : []),
  ]
}
