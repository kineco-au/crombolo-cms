/**
 * A workspace's files (story 376): texts kept once each by the SHA-256 of their
 * text (`file_blob`), and each workspace's list of path and hash
 * (`workspace_file`). The list is taken when the workspace opens; the hash then
 * is each file's merge base, and the workspace changes only its own list.
 */
import { createHash } from 'node:crypto'
import { MEMBER_TYPES_BEFORE, OLD_DEFINITION_EXTENSION, OLD_LAYOUT_FOLDERS } from '@crombolo/core'
import type { Db } from '../database.ts'
import { rowLock } from '../query.ts'

/** Where a workspace keeps its dictionary among its files. */
export const WORKSPACE_DICTIONARY = 'content/dictionary.jsonl'

/** The hash a file is kept by: the SHA-256 of its text, in hex. */
export const fileHash = (text: string): string => createHash('sha256').update(text).digest('hex')

/** Whether a key names one place: `/`-joined parts, none empty, `.` or `..`, no backslash or NUL. */
export const isPlainKey = (key: string): boolean =>
  key.length > 0 &&
  !/[\\\0]/.test(key) &&
  key.split('/').every((part) => part !== '' && part !== '.' && part !== '..')

/** Story 654: a text is kept only under a key that names one place; removing one never is refused. */
function heldToOnePlace(path: string): void {
  if (!isPlainKey(path))
    throw new Error(`${JSON.stringify(path)} is not written as one place, so it is not kept.`)
}

/** One file the workspace changed: what it was at open, and is now (null: not there). */
export interface WorkspaceFileChange {
  path: string
  base: string | null
  now: string | null
  class: string | null
}

export class WorkspaceFileRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async #put(text: string): Promise<string> {
    const hash = fileHash(text)
    const found = await this.#db.q
      .selectFrom('file_blob')
      .select('hash')
      .where('hash', '=', hash)
      .execute()
    if (found.length === 0)
      await this.#db.q
        .insertInto('file_blob')
        .values({ hash, text, size: Buffer.byteLength(text) })
        .execute()
    return hash
  }

  async #texts(hashes: readonly string[]): Promise<Map<string, string>> {
    const wanted = [...new Set(hashes)]
    const out = new Map<string, string>()
    for (let n = 0; n < wanted.length; n += 500)
      for (const row of await this.#db.q
        .selectFrom('file_blob')
        .select(['hash', 'text'])
        .where('hash', 'in', wanted.slice(n, n + 500))
        .execute())
        out.set(String(row.hash), String(row.text))
    return out
  }

  /** The workspace's list as Main's files are at open: each file's base and its own. */
  async snapshot(workspaceId: number, files: ReadonlyMap<string, string>): Promise<void> {
    for (const [path, text] of files) {
      const hash = await this.#put(text)
      await this.#db.q
        .insertInto('workspace_file')
        .values({ workspace_id: workspaceId, path, base_hash: hash, hash, class: null })
        .execute()
    }
  }

  /** Story 493: the workspace's list from the site's own, by hash: nothing is read or kept again. */
  async snapshotListed(workspaceId: number, listed: ReadonlyMap<string, string>): Promise<void> {
    const rows = [...listed].map(([path, hash]) => ({
      workspace_id: workspaceId,
      path,
      base_hash: hash,
      hash,
      class: null,
    }))
    for (let n = 0; n < rows.length; n += 200)
      await this.#db.q
        .insertInto('workspace_file')
        .values(rows.slice(n, n + 200))
        .execute()
  }

  /** Each file's hash at open and now (null: not there), by path, with no text read. */
  async hashes(
    workspaceId: number,
  ): Promise<Map<string, { base: string | null; now: string | null }>> {
    const rows = await this.#db.q
      .selectFrom('workspace_file')
      .select(['path', 'base_hash', 'hash'])
      .where('workspace_id', '=', workspaceId)
      .execute()
    return new Map(
      rows.map((row) => [
        String(row.path),
        {
          base: (row.base_hash as string | null) ?? null,
          now: (row.hash as string | null) ?? null,
        },
      ]),
    )
  }

  /**
   * Story 558: a file the workspace has not changed, brought to Main's (null: no longer
   * there) by the hash of a text already kept, or by its text.
   */
  async follow(
    workspaceId: number,
    path: string,
    now: { hash: string } | { text: string } | null,
  ): Promise<void> {
    const hash = now === null ? null : 'hash' in now ? now.hash : await this.#put(now.text)
    await this.#db.q
      .deleteFrom('workspace_file')
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .execute()
    if (hash !== null)
      await this.#db.q
        .insertInto('workspace_file')
        .values({ workspace_id: workspaceId, path, base_hash: hash, hash, class: null })
        .execute()
  }

  /** Story 834: holds the workspace's files as they are until the transaction ends. */
  async hold(workspaceId: number): Promise<void> {
    await this.#db.q
      .selectFrom('workspace_file')
      .select('path')
      .where('workspace_id', '=', workspaceId)
      .$call(rowLock(this.#db, 'update'))
      .execute()
  }

  /** The workspace's files now, by path; `prefix` keeps one folder's. */
  async files(workspaceId: number, prefix = ''): Promise<Map<string, string>> {
    const rows = await this.#db.q
      .selectFrom('workspace_file')
      .select(['path', 'hash'])
      .where('workspace_id', '=', workspaceId)
      .where('hash', 'is not', null)
      .execute()
    const kept = rows.filter((row) => String(row.path).startsWith(prefix))
    const texts = await this.#texts(kept.map((row) => String(row.hash)))
    return new Map(kept.map((row) => [String(row.path), texts.get(String(row.hash)) ?? '']))
  }

  /** Each file whose text is not what it was at open. */
  async changes(workspaceId: number, prefix = ''): Promise<WorkspaceFileChange[]> {
    const rows = (
      await this.#db.q
        .selectFrom('workspace_file')
        .select(['path', 'base_hash', 'hash', 'class'])
        .where('workspace_id', '=', workspaceId)
        .orderBy('path')
        .execute()
    ).filter(
      (row) =>
        (row.base_hash ?? null) !== (row.hash ?? null) && String(row.path).startsWith(prefix),
    )
    const texts = await this.#texts(
      rows.flatMap((row) => [row.base_hash, row.hash].filter((h): h is string => Boolean(h))),
    )
    return rows.map((row) => ({
      path: String(row.path),
      base: row.base_hash ? (texts.get(String(row.base_hash)) ?? null) : null,
      now: row.hash ? (texts.get(String(row.hash)) ?? null) : null,
      class: (row.class as string | null) ?? null,
    }))
  }

  /** Writes a file in the workspace, or removes it (null), with the class of the change. */
  async write(
    workspaceId: number,
    path: string,
    text: string | null,
    changeClass: string | null = null,
  ): Promise<void> {
    if (text !== null) heldToOnePlace(path)
    const hash = text === null ? null : await this.#put(text)
    const found = await this.#db.q
      .selectFrom('workspace_file')
      .select('path')
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .execute()
    if (found.length > 0)
      await this.#db.q
        .updateTable('workspace_file')
        .set({ hash, class: changeClass })
        .where('workspace_id', '=', workspaceId)
        .where('path', '=', path)
        .execute()
    else if (hash !== null)
      await this.#db.q
        .insertInto('workspace_file')
        .values({ workspace_id: workspaceId, path, base_hash: null, hash, class: changeClass })
        .execute()
  }

  /**
   * Story 544: the workspace's own copy of a file, removed (null) included, or undefined
   * while it reads Main's.
   */
  async held(workspaceId: number, path: string): Promise<{ text: string | null } | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_file')
      .select('hash')
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .executeTakeFirst()
    if (!row) return undefined
    if (row.hash === null) return { text: null }
    return { text: (await this.#texts([String(row.hash)])).get(String(row.hash)) ?? null }
  }

  /** A file brought up to Main's (story 380's "update from Main"): a new base, and its text. */
  async rebase(
    workspaceId: number,
    path: string,
    base: string | null,
    text: string | null,
  ): Promise<void> {
    if (text !== null || base !== null) heldToOnePlace(path)
    const baseHash = base === null ? null : await this.#put(base)
    const hash = text === null ? null : await this.#put(text)
    await this.#db.q
      .deleteFrom('workspace_file')
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .execute()
    if (baseHash !== null || hash !== null)
      await this.#db.q
        .insertInto('workspace_file')
        .values({
          workspace_id: workspaceId,
          path,
          base_hash: baseHash,
          hash,
          class: baseHash === hash ? null : 'none',
        })
        .execute()
  }

  /**
   * Story 850: the text of `path` in every workspace, as it began and as it is, by what `to`
   * makes of it. Nobody's change: a file changed there stays so, and one that is not does not.
   */
  async reword(path: string, to: (text: string) => string): Promise<void> {
    for (const row of await this.#db.q
      .selectFrom('workspace_file')
      .select(['workspace_id', 'base_hash', 'hash'])
      .where('path', '=', path)
      .execute()) {
      const texts = await this.#texts([row.base_hash, row.hash].filter((h) => h !== null))
      const next = async (hash: string | null) => {
        const text = hash === null ? undefined : texts.get(hash)
        const after = text === undefined ? undefined : to(text)
        return after === undefined || after === text ? hash : this.#put(after)
      }
      const [base_hash, hash] = [await next(row.base_hash), await next(row.hash)]
      if (base_hash !== row.base_hash || hash !== row.hash)
        await this.#db.q
          .updateTable('workspace_file')
          .set({ base_hash, hash })
          .where('workspace_id', '=', Number(row.workspace_id))
          .where('path', '=', path)
          .execute()
    }
  }

  /** Whether an open workspace, other than `except`, has changed the file at `path` (story 376). */
  async changedInOpenWorkspace(path: string, except?: number): Promise<boolean> {
    let query = this.#db.q
      .selectFrom('workspace_file as f')
      .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
      .select(['f.base_hash', 'f.hash'])
      .where('f.path', '=', path)
      .where('w.state', '=', 'open')
    if (except !== undefined) query = query.where('w.id', '!=', except)
    const rows = await query.execute()
    return rows.some((row) => (row.base_hash ?? null) !== (row.hash ?? null))
  }

  /**
   * Story 529: the open workspaces holding a file this release no longer reads, which
   * `crombolo upgrade definitions` converts. `workspaceId` asks of that one alone.
   */
  async leftBehind(workspaceId?: number): Promise<Array<{ id: number; name: string }>> {
    let query = this.#db.q
      .selectFrom('workspace_file as f')
      .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
      .select(['w.id', 'w.name'])
      .distinct()
      .where('w.state', '=', 'open')
      .where((eb) =>
        eb.or([
          eb('f.path', 'like', `schema/%${OLD_DEFINITION_EXTENSION}`),
          ...[...Object.keys(OLD_LAYOUT_FOLDERS), MEMBER_TYPES_BEFORE].map((folder) =>
            eb('f.path', 'like', `${folder}/%`),
          ),
        ]),
      )
    if (workspaceId !== undefined) query = query.where('w.id', '=', workspaceId)
    const rows = await query.orderBy('w.name').execute()
    return rows.map((row) => ({ id: Number(row.id), name: String(row.name) }))
  }

  /** Removes the workspace's list, then every text no list or change still keeps. */
  async discard(workspaceId: number): Promise<void> {
    await this.#db.q.deleteFrom('workspace_file').where('workspace_id', '=', workspaceId).execute()
    await this.collect()
  }

  /** Removes every kept text no workspace's list, change, tree or the site's own list names. */
  async collect(): Promise<void> {
    await this.#db.q
      .deleteFrom('file_blob')
      .where((eb) =>
        eb.and([
          eb(
            'hash',
            'not in',
            eb.selectFrom('workspace_file').select('hash').where('hash', 'is not', null),
          ),
          eb(
            'hash',
            'not in',
            eb.selectFrom('workspace_file').select('base_hash').where('base_hash', 'is not', null),
          ),
          // A change's texts are its history (story 381).
          eb(
            'hash',
            'not in',
            eb.selectFrom('change_item').select('before_hash').where('before_hash', 'is not', null),
          ),
          eb(
            'hash',
            'not in',
            eb.selectFrom('change_item').select('after_hash').where('after_hash', 'is not', null),
          ),
          // The site's own list, and every tree a change left (story 493).
          eb('hash', 'not in', eb.selectFrom('site_file').select('hash')),
          eb('hash', 'not in', eb.selectFrom('file_tree_entry').select('hash')),
        ]),
      )
      .execute()
  }
}
