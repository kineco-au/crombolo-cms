/** Story 1220: which files of the site's own code a change holds. docs/workspaces.md, "The site's own code". */
import { readFileSync, statSync } from 'node:fs'
import { readPublicLine } from '@crombolo/core'
import { codePatternsOf, EXTENSION_RECORD, isNeverCode } from '@crombolo/transfer'
import { publicLineAt } from './public-bytes.ts'
import { isExtensionPackageFile } from './published-code.ts'

/** Files every site reads as it starts, whatever its `package.json` names as its code. */
export const SITE_FILES =
  /^(package\.json|bun\.lockb?|crombolo\.config\.ts|(routes|jobs|middleware|handlers)\/.+\.(ts|tsx|js))$/

/** A package kept in the site, which its `package.json` names as `file:bundles/…` (story 1259). */
const KEPT_PACKAGE = /^bundles\/[^/]+\.tgz$/

/** Whether a change may hold a file as the site's own code, by its path in the site: never secrets, installs or what has a place of its own. */
export const mayHoldCode = (path: string): boolean => !isNeverCode(path.toLowerCase())

/** What the site's `package.json` names as its code; none where it can't be read. */
export function codePatternsHere(siteDir: string): string[] {
  try {
    return codePatternsOf(siteDir) ?? []
  } catch {
    return []
  }
}

/** Whether a person may put this file in a workspace by its path: one that a package of the site carries. */
export const isSiteCode = (path: string, patterns: readonly string[]): boolean =>
  mayHoldCode(path) &&
  (SITE_FILES.test(path) ||
    path === EXTENSION_RECORD ||
    isExtensionPackageFile(path) ||
    KEPT_PACKAGE.test(path) ||
    patterns.some((pattern) => new Bun.Glob(pattern).match(path)))

/** One larger is held by its bytes, whatever is in it. */
const TEXT_LIMIT = 64 * 1024 ** 2

/**
 * A file of the site's code as a change holds it: its text, or the line that names its bytes where
 * it isn't text (story 1259). A text that reads as such a line is held by its bytes too, so that no
 * file is ever taken for another's.
 */
export function saidOfCode(file: string): string {
  if (statSync(file).size > TEXT_LIMIT) return publicLineAt(file) as string
  const bytes = readFileSync(file)
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) && !readPublicLine(text)
    ? text
    : (publicLineAt(file) as string)
}
