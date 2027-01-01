/**
 * What undoing an import does first where the import isn't whole yet (story 1322).
 * docs/content-transfer.md, "Cut short".
 */

export interface Unfinished {
  /** The database says that its files, code or site data are not all in. */
  noted: boolean
  /** Somebody is at work on it. */
  atWork: boolean
  /** It swaps folders of the site, and whether it has begun to, or is through. */
  swaps: boolean
  begun: boolean
  swapped: boolean
}

/**
 * `whole`: nothing is left to finish. `wait`: it is being finished, and is undone after that.
 * `swap`: its folders are between two states, so they go in whole before they are taken out.
 * `clear`: what hasn't gone in never does. Pure.
 */
export function beforeUndo(of: Unfinished): 'whole' | 'wait' | 'swap' | 'clear' {
  if (!of.noted) return 'whole'
  if (of.atWork) return 'wait'
  return of.swaps && of.begun && !of.swapped ? 'swap' : 'clear'
}

/** Whether an import undone before it was whole had files, code or site data still to put in. Pure. */
export const leftOut = (
  of:
    | { swaps: boolean; swapped: boolean; code: boolean; coded: boolean; siteData: boolean }
    | undefined,
): boolean => !of || (of.swaps && !of.swapped) || (of.code && !of.coded) || of.siteData

export interface NamedFile {
  part: 'files' | 'code'
  /** Whether the import's folder is here, and says how far it got. */
  folder: boolean
  /** Whether the site listed the import's files as in, which is before any of its code. */
  listed: boolean
  /** Whether the import was through with this part. */
  done: boolean
  /** The file as the import would leave it, where it got so far as to note that, and as it is. */
  left: string | null | undefined
  now: string | null
  /** Whether the later import that ended this one put it in itself. */
  later?: boolean
}

/** Whether a file that an import's change names did go in, where the import ended unfinished. Pure. */
export function wentIn({ part, folder, listed, done, left, now, later }: NamedFile): boolean {
  if (done || (part === 'files' && listed)) return true
  if (later) return false
  if (folder) return left !== undefined && now === left
  // Nothing says how far its code got: one that isn't here isn't named.
  return listed && now !== null
}
