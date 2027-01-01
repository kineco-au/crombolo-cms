/** Story 1302: what of an item is not as a change left it. docs/changes.md, "One after the other". */
import type { ServedLanguage } from './served-before.ts'

/** Who may see it, its name, where it is, whether it is published, or anything else it says. */
export type Difference = 'access' | 'name' | 'place' | 'unpublished' | 'published' | 'text'

/** What was read of an item against what a change left of it. */
export interface SinceLeft {
  /** What its version changes of the one it was left at; undefined where it is that one again. */
  version: { name: boolean; text: boolean } | undefined
  /** Whether what it serves is the same, another version, or none or some where it was the other way. */
  served: 'same' | 'another' | 'unpublished' | 'published'
  /** Whether each of these is as it was. */
  access: boolean
  place: boolean
}

/**
 * In the order they are said. Another version is served with a new name or text, so it counts only
 * where neither differs. One that is another with nothing different in it, as the recycle bin
 * writes, counts as its text where nothing else is different. Pure.
 */
export function differencesOf({ version, served, access, place }: SinceLeft): Difference[] {
  const text = version ? version.text : served === 'another'
  const differs: Difference[] = [
    ...(access ? [] : (['access'] as const)),
    ...(version?.name ? (['name'] as const) : []),
    ...(place ? [] : (['place'] as const)),
    ...(served === 'unpublished' || served === 'published' ? [served] : []),
    ...(text ? (['text'] as const) : []),
  ]
  return version && differs.length === 0 ? ['text'] : differs
}

/** Whether an item has gone from being published to not since, or the other way, in all its languages. Pure. */
export function stateSince(
  was: readonly ServedLanguage[],
  now: readonly ServedLanguage[],
): 'published' | 'unpublished' | undefined {
  const [then, here] = [was, now].map((served) => served.some((one) => one.eventId !== null))
  if (then === here) return undefined
  return here ? 'published' : 'unpublished'
}
