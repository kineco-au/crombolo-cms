/**
 * Whether the site's files may be read for its definitions while an import isn't whole (story 1284).
 * docs/content-transfer.md, "Cut short".
 */
export interface EarlierImport {
  /** A later one puts in all it would, once that is whole. */
  overtaken: boolean
  /** Its types are in the database, and aren't in the files yet. */
  definitionsOut: boolean
  /** Its folder is on this server, and its files went from there into the site's folders. */
  here: boolean
  swapped: boolean
  /** Another process is at it. */
  elsewhere: boolean
}

/**
 * `go`: the files are as they should be. `finish`: this import's are put in first. `wait`: another
 * process puts them in now. `refuse`: nobody here can. Pure.
 */
export function beforeFilesRead(of: EarlierImport): 'go' | 'finish' | 'wait' | 'refuse' {
  if (of.overtaken || (of.here && of.swapped)) return 'go'
  if (of.here && !of.elsewhere) return 'finish'
  if (!of.definitionsOut) return 'go'
  return of.here ? 'wait' : 'refuse'
}
