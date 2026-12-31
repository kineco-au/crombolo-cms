/** What is done about a piece of work that was noted and isn't finished (story 1097). Pure. */

export type NextForWork =
  /** Its steps that are left are done, each of which bears being done twice. */
  | 'finish'
  /** The database hasn't its part, so what it wrote is put as it was. */
  | 'take-back'
  /** Whoever began it may still be at it. */
  | 'busy'
  /** It needs a folder that another server has. */
  | 'elsewhere'

export function nextForWork(
  work: { made: boolean; place?: string | undefined },
  /** `atIt`: whether whoever left a mark on it may still be at it; undefined where there is no mark. */
  here: { place: string | undefined; atIt: boolean | undefined },
): NextForWork {
  if (work.place !== undefined && work.place !== here.place) return 'elsewhere'
  if (here.atIt) return 'busy'
  return work.made ? 'finish' : 'take-back'
}

export type NextForFile = 'there' | 'put' | 'leave'

/**
 * What is done with a file that should say `to`: one that says neither that nor what it said `from`
 * was changed by hand, and is left alone. One cut off as it was written holds only the start of `to`.
 */
export function nextForFile(
  now: string | null,
  from: string | null,
  to: string | null,
): NextForFile {
  if (now === to) return 'there'
  if (now === from || (now !== null && to?.startsWith(now) === true)) return 'put'
  return 'leave'
}
