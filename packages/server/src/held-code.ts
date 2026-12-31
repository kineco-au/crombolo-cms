/** Story 1220: which files of the site's own code a change holds. docs/workspaces.md, "The site's own code". */
import { readFileSync } from 'node:fs'
import { codePatternsOf, EXTENSION_RECORD, isNeverCode } from '@crombolo/transfer'
import { isExtensionPackageFile } from './published-code.ts'

/** Files every site reads as it starts, whatever its `package.json` names as its code. */
export const SITE_FILES =
  /^(package\.json|bun\.lockb?|crombolo\.config\.ts|(routes|jobs|middleware|handlers)\/.+\.(ts|tsx|js))$/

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
    patterns.some((pattern) => new Bun.Glob(pattern).match(path)))

/** A file's text, or undefined for one that is none, which no change holds yet (story 1221). */
export function textOfFile(file: string): string | undefined {
  const bytes = readFileSync(file)
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) ? text : undefined
}
