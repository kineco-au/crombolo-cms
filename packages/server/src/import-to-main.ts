/**
 * Which imports are written to Main rather than put into a change (story 1119).
 * docs/workspaces.md, "What may write to Main". Pure.
 */
import type { ContentImportInput } from './bundle-install.ts'

/** What an import written to Main is. */
export type WrittenToMain =
  /** A new site's first content. */
  | 'first content'
  /** What of a deploy no change holds. */
  | 'no change holds it'
  /** An extension's own content, live with its code. */
  | 'extension'
  /** A whole site put in the place of another in one act: until 1222. */
  | 'whole site'

type Asked = Pick<
  ContentImportInput,
  'firstContent' | 'unheld' | 'aside' | 'stage' | 'expects' | 'replace'
>

/** Why an import is written to Main, or undefined for one that goes into a change. */
export function writtenToMain(asked: Asked): WrittenToMain | undefined {
  if (asked.firstContent) return 'first content'
  if (asked.unheld) return 'no change holds it'
  if (asked.aside || asked.stage) return undefined
  if (asked.expects === 'extension') return 'extension'
  return asked.replace ? 'whole site' : undefined
}
