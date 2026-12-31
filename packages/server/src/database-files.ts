/**
 * Story 544: files a change carries that the site keeps as rows, not on disk: the
 * dictionary (story 392), the settings and hand-made redirects, and the rows of the
 * tables made here (story 549). Each is a line per
 * item with its `key`, so a merge goes three ways by item. Main's text is read from its
 * rows, and a merge or an applied change brings the rows to the file. docs/changes.md,
 * "Settings in a change".
 */
import { isPublicFileKey } from '@crombolo/core'
import {
  type Db,
  isDatabaseFile,
  SETTINGS_EXTENSIONS_PREFIX,
  SETTINGS_MEDIA_ACCESS_FILE,
  SETTINGS_SEO_FILE,
  SITE_DICTIONARY_FILE,
  SITE_REDIRECTS_FILE,
} from '@crombolo/data'
import {
  applyDictionaryLines,
  mergeDictionaryLines,
  sharedDictionaryLines,
} from './adapters/workspace-dictionary.ts'
import { SETTINGS_FILES } from './settings-files.ts'
import { tableRowsFiles, tableRowsOrder } from './table-rows-files.ts'

export * from './keyed-lines.ts'

/** One kind of database file. */
export interface DatabaseFileKind {
  /** Whether this kind writes the file at `path`. */
  matches(path: string): boolean
  /** Every such file Main holds now. */
  paths(db: Db): Promise<string[]>
  /** Main's file, from its rows: null where it holds none. */
  shared(db: Db, path: string): Promise<string | null>
  /**
   * Brings Main's rows from `before` to `after`, item by item: an item neither names is
   * left as it is.
   */
  apply(tx: Db, path: string, after: string | null, before: string | null): Promise<void>
  /** After the transaction: what the change touched reaches every node. */
  applied?(db: Db, path: string): Promise<void>
  /** Three ways for this file. */
  merge(base: string | null, mine: string | null, theirs: string | null): { text: string } | null
}

const dictionary: DatabaseFileKind = {
  matches: (path) => path === SITE_DICTIONARY_FILE,
  paths: async () => [SITE_DICTIONARY_FILE],
  shared: (db) => sharedDictionaryLines(db),
  async apply(tx, _path, after) {
    if (typeof after === 'string') await applyDictionaryLines(tx, after)
  },
  merge: mergeDictionaryLines,
}

const kinds: readonly DatabaseFileKind[] = [dictionary, ...SETTINGS_FILES, tableRowsFiles]

/** Database files in the order a change applies them: settings, then each owner's tables as made. */
export function inApplyOrder<T extends readonly [string, ...unknown[]]>(db: Db, files: T[]): T[] {
  return [...files].sort(([a], [b]) => tableRowsOrder(db, a) - tableRowsOrder(db, b))
}

/** The kind that writes `path`, or undefined for a file kept on disk. */
export const databaseFileOf = (path: string): DatabaseFileKind | undefined =>
  isDatabaseFile(path) ? kinds.find((kind) => kind.matches(path)) : undefined

/** Whether a workspace holds the file only once it changes it, and is Main's until then. */
export const heldOnceChanged = (path: string): boolean =>
  isDatabaseFile(path) || isPublicFileKey(path) || path.startsWith('site/')

/** Main's text of a database file, or null when it holds none or no kind writes it. */
export async function databaseFileText(db: Db, path: string): Promise<string | null> {
  const kind = databaseFileOf(path)
  return kind ? kind.shared(db, path) : null
}

/** Every database file Main holds now, by path. */
export async function databaseFilesNow(db: Db): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const kind of kinds)
    for (const path of await kind.paths(db)) {
      const text = await kind.shared(db, path)
      if (text !== null) out.set(path, text)
    }
  return out
}

/** Brings Main's rows to a merged or applied file; false when no kind writes it. */
export async function applyDatabaseFile(
  tx: Db,
  path: string,
  after: string | null,
  before: string | null,
): Promise<boolean> {
  const kind = databaseFileOf(path)
  if (!kind) return false
  await kind.apply(tx, path, after, before)
  return true
}

/** What follows an applied database file, once its transaction has committed. */
export async function afterDatabaseFile(db: Db, path: string): Promise<void> {
  await databaseFileOf(path)?.applied?.(db, path)
}

/** Three ways for a database file; undefined when no kind writes it. */
export function mergeDatabaseFile(
  path: string,
  base: string | null,
  mine: string | null,
  theirs: string | null,
): { text: string | null } | null | undefined {
  const kind = databaseFileOf(path)
  if (!kind) return undefined
  if (mine === theirs) return { text: mine }
  if (theirs === base) return { text: mine }
  if (mine === base) return { text: theirs }
  return kind.merge(base, mine, theirs)
}

export {
  SETTINGS_EXTENSIONS_PREFIX,
  SETTINGS_MEDIA_ACCESS_FILE,
  SETTINGS_SEO_FILE,
  SITE_DICTIONARY_FILE,
  SITE_REDIRECTS_FILE,
}
