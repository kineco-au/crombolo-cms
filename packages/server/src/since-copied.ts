/**
 * What becomes of a file the site had changed since an import copied its folders (story 1284).
 * docs/content-transfer.md, "Changed while an import runs".
 */
import type { FileHash } from './written-files.ts'

export interface SinceCopied {
  /** The site's file as the import copied it, and as it is; null where there is none. */
  copied: FileHash
  now: FileHash
  /** As the import would leave it. */
  next: FileHash
}

/**
 * `import`: nobody changed it since, so it goes as the import has it. `site`: it stays as it is now.
 * `named`: it stays too, where the import would have it otherwise, which is said. Pure.
 */
export function sinceCopied(
  { copied, now, next }: SinceCopied,
  replace: boolean,
): 'import' | 'site' | 'named' {
  if (now === copied) return 'import'
  // A merge that leaves a file alone has it as it copied it; a whole replace leaves none alone.
  return now !== next && (replace || next !== copied) ? 'named' : 'site'
}
