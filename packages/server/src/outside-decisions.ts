/** What is made of a file found otherwise than Main has it (story 1245). docs/changes.md. Pure. */

export type NextForOutside =
  /** Somebody changed it in this folder. */
  | 'record'
  /** The folder has an earlier text of Main's, and never had the one Main has now. */
  | 'behind'
  /** The folder lacks it and isn't known to have had it. */
  | 'missing'

/** Each text by its hash; null where there is no file. */
export interface FoundOutside {
  folder: string | null
  main: string | null
  /** Whether Main ever had the folder's text there. */
  wasMains: boolean
  /** What the folder is known to have had; undefined where nothing is known of it. */
  had: string | null | undefined
}

export function nextForOutside({ folder, main, wasMains, had }: FoundOutside): NextForOutside {
  if (folder === null) return had ? 'record' : 'missing'
  if (!wasMains || (had !== undefined && had === main)) return 'record'
  return 'behind'
}
