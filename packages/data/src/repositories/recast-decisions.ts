/**
 * What a change of a field's editor does with each stored value, decided from what was read.
 * docs/schema-as-code.md, "A field given another editor".
 */
import { isRecast, type ValueStorageTypeName } from '@crombolo/core'

/** How a field's values are kept. */
export interface Kept {
  editor: string
  storage: ValueStorageTypeName
}

export const differ = (was: Kept, is: Kept): boolean =>
  was.storage !== is.storage || isRecast(was.editor, is.editor)

/**
 * Whether a workspace takes a field's change in Main as its own: it has no copy of the field, or
 * one kept as Main's was. One it keeps otherwise is converted by its publish.
 */
export const takesMains = (was: Kept, own: Kept | undefined): boolean => !own || !differ(was, own)

export interface RowRead {
  /** What the new editor makes of it: a value, nothing, or what would lose something of it. */
  becomes: 'a value' | 'nothing' | 'lost'
  /** Current, live, or what a workspace has now. */
  shown: boolean
  /** Whether one that is lost is to read empty, as it would else be read by the new editor. */
  emptied: boolean
  /** Whether an earlier value of the same field was written again, after this one. */
  follows: boolean
}

/** The last row of a value is the one shown, so those after one written again are too. */
export function rowWritten(row: RowRead): 'in place' | 'again' | 'emptied' | 'as it was' | 'left' {
  if (row.becomes === 'lost') {
    if (row.emptied && row.shown) return 'emptied'
    return row.follows ? 'as it was' : 'left'
  }
  if (row.follows) return 'again'
  return row.becomes === 'a value' ? 'in place' : 'left'
}
