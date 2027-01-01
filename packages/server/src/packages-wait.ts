/**
 * Story 1220: a note in the site's folder that packages wait to be installed, for a server that is
 * starting and reads the site's code before it can ask the database.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeFileAtomic } from './atomic-write.ts'

export const UNTIL_THEN = 'Don’t restart the site until they are, or revert the change.'

/** What a publish or an undo says where its packages aren't installed. */
export const NOT_INSTALLED_YET = `Its packages aren’t installed yet. The site tries again every minute. ${UNTIL_THEN}`

export const waitFile = (siteDir: string) => join(siteDir, '.crombolo', 'packages-wait.json')

export interface PackagesWait {
  /** The folders to install in, by path in the site: '' for its own. */
  folders: string[]
  /** Done by a server before it read the site's code, so it needs no other start. */
  installed?: true
}

export function packagesWait(siteDir: string): PackagesWait | undefined {
  try {
    const read = JSON.parse(readFileSync(waitFile(siteDir), 'utf8')) as Partial<PackagesWait>
    if (!Array.isArray(read.folders)) return undefined
    return { folders: read.folders, ...(read.installed ? { installed: true } : {}) }
  } catch {
    return undefined
  }
}

/** What to say while packages of what was published aren't installed, and so before any restart (story 1328). */
export const packagesMissing = (siteDir: string): string | undefined => {
  const wait = packagesWait(siteDir)
  return wait && !wait.installed ? NOT_INSTALLED_YET : undefined
}

/** What waits once `folders` do too: what was installed before them is as it was. */
export function waitingWith(
  now: PackagesWait | undefined,
  folders: readonly string[],
): PackagesWait {
  const before = now && !now.installed ? now.folders : []
  return { folders: [...new Set([...before, ...folders])].sort() }
}

/** Said in the folder before the files that need it are put there. */
export function markPackagesWait(siteDir: string, folders: readonly string[]): void {
  const file = waitFile(siteDir)
  mkdirSync(dirname(file), { recursive: true })
  writeFileAtomic(file, `${JSON.stringify(waitingWith(packagesWait(siteDir), folders))}\n`)
}
