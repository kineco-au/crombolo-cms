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
