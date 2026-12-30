/**
 * The site's files by hash (story 493). `site_file` lists what Main holds now; a tree is
 * that whole list kept once under a hash of its lines, and a change names the tree it
 * left. The files on disk stay the truth: this is the record beside them.
 */
import { createHash } from 'node:crypto'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { fileHash, namingTexts, textsOf } from './kept-texts.ts'

/** The largest file listed, as a workspace copies one. */
export const SITE_FILE_LIMIT = 1024 * 1024

/** Where the dictionary is listed, as a workspace holds it. */
export const SITE_DICTIONARY_FILE = 'content/dictionary.jsonl'

/** Story 544: the settings and hand-made redirects a change carries, written from the database. */
export const SETTINGS_SEO_FILE = 'settings/seo.jsonl'
export const SETTINGS_MEDIA_ACCESS_FILE = 'settings/media-access.jsonl'
/** Story 596: the words that mean the same in site search. */
export const SETTINGS_SYNONYMS_FILE = 'settings/synonyms.jsonl'
export const SETTINGS_EXTENSIONS_PREFIX = 'settings/extensions/'
export const SITE_REDIRECTS_FILE = 'content/redirects.jsonl'

/** The largest file written from the database: a site's redirects outgrow a definition's limit. */
export const DATABASE_FILE_LIMIT = 16 * 1024 * 1024

const EXTENSION_FILE = /^settings\/extensions\/[A-Za-z0-9._@-]+\.jsonl$/

/** Whether a path is one of an extension's settings files. Pure. */
export const isExtensionSettingsFile = (path: string) => EXTENSION_FILE.test(path)

/** The extension a settings file is for, or undefined. Pure. */
export const extensionOfSettingsFile = (path: string) =>
  isExtensionSettingsFile(path)
    ? path.slice(SETTINGS_EXTENSIONS_PREFIX.length, -'.jsonl'.length)
    : undefined

/** Story 549: where a table made here carries its rows, `data/<owner>/<table>.jsonl`. */
export const TABLE_ROWS_PREFIX = 'data/'

const TABLE_ROWS_FILE = /^data\/(site|[a-z][a-z0-9-]{1,38})\/([a-z][a-z0-9_]{0,62})\.jsonl$/

/** The file a made-here table's rows travel in. Pure. */
export const tableRowsFile = (owner: string, table: string) =>
  `${TABLE_ROWS_PREFIX}${owner}/${table}.jsonl`

/** The owner and table a rows file is for, or undefined. Pure. */
export function tableOfRowsFile(path: string): { owner: string; table: string } | undefined {
  const found = TABLE_ROWS_FILE.exec(path)
  return found ? { owner: found[1] as string, table: found[2] as string } : undefined
}

/** Whether a path is a made-here table's rows. Pure. */
export const isTableRowsFile = (path: string) => TABLE_ROWS_FILE.test(path)

/** Whether a path is a file the site writes from its database rather than keeps on disk. Pure. */
export const isDatabaseFile = (path: string) =>
  path === SITE_DICTIONARY_FILE ||
  path === SETTINGS_SEO_FILE ||
  path === SETTINGS_MEDIA_ACCESS_FILE ||
  path === SETTINGS_SYNONYMS_FILE ||
  path === SITE_REDIRECTS_FILE ||
  isExtensionSettingsFile(path) ||
  isTableRowsFile(path)

/**
 * Whether a path is one of the settings files story 544 added, or a made-here table's rows
 * (story 549), which travel as they do. Pure.
 */
export const isSettingsFile = (path: string) =>
  isDatabaseFile(path) && path !== SITE_DICTIONARY_FILE

const LISTED: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['schema/', ['.ts']],
  ['components/', ['.tsx', '.ts']],
  ['stylesheets/', ['.css']],
  ['scripts/', ['.js']],
]

/** Story 708: where webhooks were kept before each environment kept its own; carried by nothing. */
export const WEBHOOK_FILES_PREFIX = 'schema/webhooks/'

/** Whether a change's file is one the site lists: an area a workspace copies, and a file it takes. */
export function isListedSiteFile(path: string, text: string | null): boolean {
  if (isDatabaseFile(path)) return text === null || Buffer.byteLength(text) <= DATABASE_FILE_LIMIT
  if (text !== null && Buffer.byteLength(text) > SITE_FILE_LIMIT) return false
  if (path.startsWith(WEBHOOK_FILES_PREFIX)) return false
  const lower = path.toLowerCase()
  return LISTED.some(
    ([prefix, extensions]) => path.startsWith(prefix) && extensions.some((e) => lower.endsWith(e)),
  )
}

/** A list's hash: the SHA-256 of its `path` and `hash` lines, in path order. */
export function treeHash(files: ReadonlyMap<string, string>): string {
  const lines = [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return createHash('sha256')
    .update(lines.map(([path, hash]) => `${path}\0${hash}\n`).join(''))
    .digest('hex')
}

export class SiteFileRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** The tree the list is now, or undefined while the list has not been taken. */
  async currentTree(): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('site_file_state')
      .select('tree_hash')
      .where('id', '=', 1)
      .executeTakeFirst()
    return row ? String(row.tree_hash) : undefined
  }

  /** The list now: each path and the hash of its text. */
  async list(): Promise<Map<string, string>> {
    const rows = await this.#db.q.selectFrom('site_file').select(['path', 'hash']).execute()
    return new Map(rows.map((row) => [String(row.path), String(row.hash)]))
  }

  /** Of these texts, each by its path, those that were Main's there at some time still kept. */
  async everHeld(
    files: ReadonlyArray<readonly [path: string, hash: string]>,
  ): Promise<Set<string>> {
    const out = new Set<string>()
    for (const [path, hash] of files) {
      const row = await this.#db.q
        .selectFrom('file_tree_entry')
        .select('path')
        .where('path', '=', path)
        .where('hash', '=', hash)
        .limit(1)
        .executeTakeFirst()
      if (row) out.add(path)
    }
    return out
  }

  /** The texts kept under these hashes; one that is lost is left out. */
  texts(hashes: readonly string[]): Promise<Map<string, string>> {
    return textsOf(this.#db, hashes)
  }

  /** Keeps the list as a tree, once, and makes it the current one. */
  async #keepTree(taking: boolean): Promise<string> {
    const files = await this.list()
    const hash = treeHash(files)
    const known = await this.#db.q
      .selectFrom('file_tree')
      .select('hash')
      .where('hash', '=', hash)
      .execute()
    if (known.length === 0) {
      await this.#db.q.insertInto('file_tree').values({ hash, files: files.size }).execute()
      const entries = [...files].map(([path, file]) => ({ tree_hash: hash, path, hash: file }))
      for (let n = 0; n < entries.length; n += 200)
        await this.#db.q
          .insertInto('file_tree_entry')
          .values(entries.slice(n, n + 200))
          .execute()
    }
    if (taking)
      await this.#db.q
        .insertInto('site_file_state')
        .values({ id: 1, tree_hash: hash, taken_at: DbDate.toDb(new Date()) })
        .execute()
    else
      await this.#db.q
        .updateTable('site_file_state')
        .set({ tree_hash: hash })
        .where('id', '=', 1)
        .execute()
    return hash
  }

  /** Takes the whole list for the first time, from the files as they are. */
  async take(files: ReadonlyMap<string, string>): Promise<string> {
    return namingTexts(this.#db, { texts: files.values() }, async (tx) => {
      await tx.q.deleteFrom('site_file').execute()
      await tx.q.deleteFrom('site_file_state').execute()
      for (const some of inChunks(files))
        await tx.q
          .insertInto('site_file')
          .values(some.map(([path, text]) => ({ path, hash: fileHash(text) })))
          .execute()
      return new SiteFileRepository(tx).#keepTree(true)
    })
  }

  /**
   * Sets files in the list (null: no longer there), and the tree with them. Nothing
   * while the list has not been taken: the first taking reads every file as it is.
   */
  async set(files: ReadonlyArray<readonly [string, string | null]>): Promise<string | undefined> {
    const current = await this.currentTree()
    if (current === undefined || files.length === 0) return current
    return namingTexts(this.#db, { texts: files.map(([, text]) => text) }, async (tx) => {
      for (const [path, text] of files) {
        await tx.q.deleteFrom('site_file').where('path', '=', path).execute()
        if (text !== null)
          await tx.q
            .insertInto('site_file')
            .values({ path, hash: fileHash(text) })
            .execute()
      }
      return new SiteFileRepository(tx).#keepTree(false)
    })
  }

  /** Keeps again texts the list names that were lost, as found where the site has its files. */
  async keepAgain(texts: readonly string[]): Promise<void> {
    await namingTexts(this.#db, { texts }, async () => {})
  }

  /** Names the current tree on a change, as the one it left. */
  async stamp(runId: string): Promise<void> {
    const tree = await this.currentTree()
    if (tree === undefined) return
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ tree_hash: tree })
      .where('id', '=', runId)
      .execute()
  }

  /** The tree a change left, or undefined for one from before the list was kept. */
  async treeOf(runId: string): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('tree_hash')
      .where('id', '=', runId)
      .executeTakeFirst()
    return row?.tree_hash ? String(row.tree_hash) : undefined
  }

  /** A tree's files: each path and the hash of its text. */
  async at(tree: string): Promise<Map<string, string>> {
    const rows = await this.#db.q
      .selectFrom('file_tree_entry')
      .select(['path', 'hash'])
      .where('tree_hash', '=', tree)
      .execute()
    return new Map(rows.map((row) => [String(row.path), String(row.hash)]))
  }
}
