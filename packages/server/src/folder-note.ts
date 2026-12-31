/** What a site's folder is known to have had: its listed files by hash, kept in the folder (story 1245). */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileHash, isDatabaseFile, isListedSiteFile } from '@crombolo/data'
import { writeFileAtomic } from './atomic-write.ts'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'

const log = logger('files')

export type FolderDirs = Pick<CromboloConfig, 'siteDir' | 'schemaDir' | 'componentsDir'> &
  Partial<Pick<CromboloConfig, 'stylesheetsDir' | 'scriptsDir'>>

interface Note {
  /** Where the site keeps its files: a note about other folders says nothing of these. */
  dirs: string
  files: Record<string, string>
}

const noteFile = (dirs: FolderDirs) => join(dirs.siteDir, '.crombolo', 'files.json')
const dirsOf = ({ siteDir, ...dirs }: FolderDirs) =>
  [dirs.schemaDir, dirs.componentsDir]
    .map((dir) => relative(siteDir, dir).replaceAll('\\', '/'))
    .join('|')

/** Each listed file the folder is known to have had, by hash; undefined where nothing is known. */
export function folderHad(dirs: FolderDirs): ReadonlyMap<string, string> | undefined {
  try {
    if (!existsSync(noteFile(dirs))) return undefined
    const note = JSON.parse(readFileSync(noteFile(dirs), 'utf8')) as Note
    if (note.dirs !== dirsOf(dirs)) return undefined
    return new Map(Object.entries(note.files))
  } catch {
    return undefined
  }
}

const told = new Set<string>()
/** Logs once for each site in this process, however often it is found again; whether it did. */
export function sayOnce(
  dirs: FolderDirs,
  message: string,
  given: Record<string, unknown>,
): boolean {
  const key = JSON.stringify([dirs.siteDir, message, given])
  if (told.has(key)) return false
  told.add(key)
  log.warning(message, given)
  return true
}

function write(dirs: FolderDirs, files: ReadonlyMap<string, string>): void {
  const sorted = [...files].sort(([a], [b]) => (a < b ? -1 : 1))
  const text = `${JSON.stringify({ dirs: dirsOf(dirs), files: Object.fromEntries(sorted) }, null, 1)}\n`
  try {
    const file = noteFile(dirs)
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return
    writeFileAtomic(file, text)
  } catch (error) {
    sayOnce(
      dirs,
      'The folder {siteDir} can’t be written to, so a file taken out of it isn’t known from one it never had: {error}',
      { siteDir: dirs.siteDir, error: (error as NodeJS.ErrnoException).code ?? String(error) },
    )
  }
}

const kept = (path: string, text: string) => !isDatabaseFile(path) && isListedSiteFile(path, text)

/** Notes the folder's files as they are now. */
export const noteFolder = (dirs: FolderDirs, now: ReadonlyMap<string, string>): void =>
  write(
    dirs,
    new Map([...now].flatMap(([path, text]) => (kept(path, text) ? [[path, fileHash(text)]] : []))),
  )

/** Notes files just written in the folder, or taken away. */
export function noteFiles(
  dirs: FolderDirs,
  files: ReadonlyArray<readonly [path: string, text: string | null]>,
): void {
  const next = new Map(folderHad(dirs))
  for (const [path, text] of files)
    if (text === null) next.delete(path)
    else if (kept(path, text)) next.set(path, fileHash(text))
  write(dirs, next)
}
