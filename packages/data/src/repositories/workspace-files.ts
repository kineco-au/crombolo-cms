/**
 * A workspace's files (story 376): texts kept once each by the SHA-256 of their
 * text (`file_blob`), and each workspace's list of path and hash
 * (`workspace_file`). The list is taken when the workspace opens; the hash then
 * is each file's merge base, and the workspace changes only its own list.
 */
import {
  atVersionOf,
  MEMBER_TYPES_BEFORE,
  OLD_DEFINITION_EXTENSION,
  OLD_LAYOUT_FOLDERS,
  SITE_SETTINGS_FILE,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { rowLock } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import {
  collectTexts,
  fileHash,
  LostTextError,
  namingTexts,
  textIfKept,
  textsOf,
  withTexts,
} from './kept-texts.ts'
import { workedIn } from './workspace-activity.ts'

/** Where a workspace keeps its dictionary among its files. */
export const WORKSPACE_DICTIONARY = 'content/dictionary.jsonl'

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

/**
 * One file the workspace changed: what it was at open, and is now (null: not there). A side named
 * in `lost` is an error naming the file as it is read; `textIfKept` asks without one.
 */
export interface WorkspaceFileChange {
  path: string
  base: string | null
  now: string | null
  class: string | null
  lost?: ReadonlyArray<'base' | 'now'>
}

const lostNow = (path: string) =>
  new LostTextError(
    path,
    `The text of ${path} is lost. Save the file again, or undo its changes to have Main's.`,
  )

const lostBase = (path: string) =>
  new LostTextError(
    path,
    `The text ${path} had when the workspace opened is lost. Undo its changes to have Main's, then save the file again.`,
  )

const lostError = ({ path, lost }: WorkspaceFileChange) =>
  lost?.includes('now') ? lostNow(path) : lostBase(path)

/** What is said of a file whose text is lost. */
export const lostTextWords = (change: WorkspaceFileChange): string => lostError(change).message

/** The text a changed file is named and placed by: as it is now, or as it was. */
export const keptText = (
  change: Pick<WorkspaceFileChange, 'base' | 'now' | 'lost'>,
): string | null => textIfKept(change, 'now') ?? textIfKept(change, 'base') ?? null

/** The numbers of workspaces that have files and aren't there (story 1263). */
export async function filesOfNoWorkspace(db: Db): Promise<number[]> {
  const rows = await db.q
    .selectFrom('workspace_file as f')
    .leftJoin('workspace as w', 'w.id', 'f.workspace_id')
    .select('f.workspace_id')
    .distinct()
    .where('w.id', 'is', null)
    .orderBy('f.workspace_id')
    .execute()
  return rows.map((row) => Number(row.workspace_id))
}

export class WorkspaceFileRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /**
   * Story 927: `schema.ts` at the version it began from, as one kept before 0.116.0 may not be;
   * `texts` holds what that makes of it. A version alone is then no change.
   */
  async #atItsVersion<T extends { path: string; base_hash: string | null; hash: string | null }>(
    rows: T[],
    texts = new Map<string, string>(),
  ): Promise<T[]> {
    const at = rows.findIndex((row) => row.path === SITE_SETTINGS_FILE)
    const row = rows[at]
    if (!row?.base_hash || !row.hash || row.base_hash === row.hash) return rows
    const kept = await textsOf(this.#db, [row.base_hash, row.hash])
    const own = kept.get(String(row.hash))
    if (own === undefined) return rows
    const text = atVersionOf(SITE_SETTINGS_FILE, own, kept.get(String(row.base_hash)) ?? null)
    if (text === own) return rows
    const hash = fileHash(text)
    texts.set(hash, text)
    return rows.with(at, { ...row, hash })
  }

  /** The workspace's list as Main's files are at open: each file's base and its own. */
  async snapshot(workspaceId: number, files: ReadonlyMap<string, string>): Promise<void> {
    await namingTexts(this.#db, { texts: files.values() }, (tx) =>
      this.#opened(
        tx,
        workspaceId,
        [...files].map(([path, text]) => [path, fileHash(text)] as const),
      ),
    )
  }

  /** Story 493: the workspace's list from the site's own, by hash: nothing is read or kept again. */
  async snapshotListed(workspaceId: number, listed: ReadonlyMap<string, string>): Promise<void> {
    await namingTexts(this.#db, { hashes: listed.values() }, (tx) =>
      this.#opened(tx, workspaceId, [...listed]),
    )
  }

  /** At open: what a lost workspace left under this number, which SQLite gives again, goes first (story 1263). */
  async #opened(
    tx: Db,
    workspaceId: number,
    files: ReadonlyArray<readonly [string, string]>,
  ): Promise<void> {
    await tx.q.deleteFrom('workspace_file').where('workspace_id', '=', workspaceId).execute()
    await this.#began(tx, workspaceId, files)
  }

  async #began(
    tx: Db,
    workspaceId: number,
    files: ReadonlyArray<readonly [string, string]>,
  ): Promise<void> {
    for (const some of inChunks(files))
      await tx.q
        .insertInto('workspace_file')
        .values(
          some.map(([path, hash]) => ({
            workspace_id: workspaceId,
            path,
            base_hash: hash,
            hash,
            class: null,
          })),
        )
        .execute()
  }

  /** Each file's hash at open and now (null: not there), by path, with no text read. */
  async hashes(
    workspaceId: number,
  ): Promise<Map<string, { base: string | null; now: string | null }>> {
    const rows = await this.#atItsVersion(
      await this.#db.q
        .selectFrom('workspace_file')
        .select(['path', 'base_hash', 'hash'])
        .where('workspace_id', '=', workspaceId)
        .execute(),
    )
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
    const hash = now === null ? null : 'hash' in now ? now.hash : fileHash(now.text)
    const held = now && 'text' in now ? { texts: [now.text] } : { hashes: [hash] }
    await namingTexts(this.#db, held, async (tx) => {
      await tx.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspaceId)
        .where('path', '=', path)
        .execute()
      if (hash !== null) await this.#began(tx, workspaceId, [[path, hash]])
    })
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

  /** The paths of the workspace's files now; `prefix` keeps one folder's. No text is read. */
  async paths(workspaceId: number, prefix = ''): Promise<Set<string>> {
    return new Set((await this.#named(workspaceId, (p) => p.startsWith(prefix))).keys())
  }

  /**
   * The workspace's files now, by path: those of one folder, or those `which` picks. A text among
   * them that is lost is an error naming its file.
   */
  async files(
    workspaceId: number,
    which: string | ((path: string) => boolean) = '',
  ): Promise<Map<string, string>> {
    const own = new Map<string, string>()
    const named = await this.#named(
      workspaceId,
      typeof which === 'string' ? (path) => path.startsWith(which) : which,
      own,
    )
    const texts = new Map([...(await textsOf(this.#db, named.values())), ...own])
    return new Map(
      [...named].map(([path, hash]) => {
        const text = texts.get(hash)
        if (text === undefined) throw lostNow(path)
        return [path, text]
      }),
    )
  }

  async #named(
    workspaceId: number,
    which: (path: string) => boolean,
    /** Given, `schema.ts` is named at its own version, and its text put here. */
    own?: Map<string, string>,
  ): Promise<Map<string, string>> {
    const rows = await this.#db.q
      .selectFrom('workspace_file')
      .select(['path', 'base_hash', 'hash'])
      .where('workspace_id', '=', workspaceId)
      .where('hash', 'is not', null)
      .execute()
    const picked = rows.filter((row) => which(String(row.path)))
    return new Map(
      (own ? await this.#atItsVersion(picked, own) : picked).map((row) => [
        String(row.path),
        String(row.hash),
      ]),
    )
  }

  /** Each file whose text is not what it was at open. */
  async changes(workspaceId: number, prefix = ''): Promise<WorkspaceFileChange[]> {
    const own = new Map<string, string>()
    const rows = (
      await this.#atItsVersion(
        await this.#db.q
          .selectFrom('workspace_file')
          .select(['path', 'base_hash', 'hash', 'class'])
          .where('workspace_id', '=', workspaceId)
          .orderBy('path')
          .execute(),
        own,
      )
    ).filter(
      (row) =>
        (row.base_hash ?? null) !== (row.hash ?? null) && String(row.path).startsWith(prefix),
    )
    const texts = new Map([
      ...(await textsOf(
        this.#db,
        rows.flatMap((row) => [row.base_hash, row.hash]),
      )),
      ...own,
    ])
    return rows.map((row) => {
      const path = String(row.path)
      return withTexts(
        { path, class: (row.class as string | null) ?? null },
        { base: row.base_hash, now: row.hash },
        texts,
        (side) => (side === 'now' ? lostNow(path) : lostBase(path)),
      )
    })
  }

  /** Story 927: a `schema.ts` to be written, at the version the workspace's began from. */
  async #atBase(workspaceId: number, path: string, text: string): Promise<string> {
    if (path !== SITE_SETTINGS_FILE) return text
    const row = await this.#db.q
      .selectFrom('workspace_file')
      .select('base_hash')
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .executeTakeFirst()
    const base = row?.base_hash ?? null
    return atVersionOf(path, text, (await textsOf(this.#db, [base])).get(base ?? '') ?? null)
  }

  /** Writes a file in the workspace, or removes it (null), with the class of the change. */
  async write(
    workspaceId: number,
    path: string,
    text: string | null,
    changeClass: string | null = null,
  ): Promise<void> {
    if (text !== null) heldToOnePlace(path)
    const own = text === null ? null : await this.#atBase(workspaceId, path, text)
    const hash = own === null ? null : fileHash(own)
    await namingTexts(this.#db, { texts: [own] }, async (tx) => {
      const found = await tx.q
        .selectFrom('workspace_file')
        .select('path')
        .where('workspace_id', '=', workspaceId)
        .where('path', '=', path)
        .execute()
      if (found.length > 0)
        await tx.q
          .updateTable('workspace_file')
          .set({ hash, class: changeClass })
          .where('workspace_id', '=', workspaceId)
          .where('path', '=', path)
          .execute()
      else if (hash !== null)
        await tx.q
          .insertInto('workspace_file')
          .values({ workspace_id: workspaceId, path, base_hash: null, hash, class: changeClass })
          .execute()
    })
    await workedIn(this.#db, workspaceId)
  }

  /**
   * Story 544: the workspace's own copy of a file, removed (null) included, or undefined
   * while it reads Main's.
   */
  async held(workspaceId: number, path: string): Promise<{ text: string | null } | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_file')
      .select(['path', 'base_hash', 'hash'])
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .executeTakeFirst()
    if (!row) return undefined
    const own = new Map<string, string>()
    const hash = (await this.#atItsVersion([row], own))[0]?.hash
    if (!hash) return { text: null }
    const text = own.get(hash) ?? (await textsOf(this.#db, [hash])).get(hash)
    if (text === undefined) throw lostNow(path)
    return { text }
  }

  /** Whether the workspace names a text for the file, now or at open, that is lost. */
  async isLost(workspaceId: number, path: string): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('workspace_file')
      .select(['hash', 'base_hash'])
      .where('workspace_id', '=', workspaceId)
      .where('path', '=', path)
      .executeTakeFirst()
    const named = [row?.hash, row?.base_hash].filter((hash) => typeof hash === 'string')
    const texts = await textsOf(this.#db, named)
    return named.some((hash) => !texts.has(hash))
  }

  /** Each file the workspace changed whose text is lost, as it is said. */
  async lostIn(workspaceId: number): Promise<LostTextError[]> {
    return (await this.changes(workspaceId)).flatMap((change) =>
      change.lost ? [lostError(change)] : [],
    )
  }

  /** Refuses, naming the first, where a file the workspace changed has lost its text. */
  async assertKept(workspaceId: number): Promise<void> {
    const [lost] = await this.lostIn(workspaceId)
    if (lost) throw lost
  }

  /** Whether any of the files `which` picks has lost its text. */
  async losing(workspaceId: number, which: (path: string) => boolean): Promise<boolean> {
    const named = [...(await this.#named(workspaceId, which)).values()]
    const texts = await textsOf(this.#db, named)
    return named.some((hash) => !texts.has(hash))
  }

  /** A file brought up to Main's (story 380's "update from Main"): a new base, and its text. */
  async rebase(
    workspaceId: number,
    path: string,
    base: string | null,
    text: string | null,
  ): Promise<void> {
    if (text !== null || base !== null) heldToOnePlace(path)
    const own = atVersionOf(path, text, base)
    const baseHash = base === null ? null : fileHash(base)
    const hash = own === null ? null : fileHash(own)
    await namingTexts(this.#db, { texts: [base, own] }, async (tx) => {
      await tx.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspaceId)
        .where('path', '=', path)
        .execute()
      if (baseHash !== null || hash !== null)
        await tx.q
          .insertInto('workspace_file')
          .values({
            workspace_id: workspaceId,
            path,
            base_hash: baseHash,
            hash,
            class: baseHash === hash ? null : 'none',
          })
          .execute()
    })
    await workedIn(this.#db, workspaceId)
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
      const texts = await textsOf(this.#db, [row.base_hash, row.hash])
      const next = (hash: string | null) => {
        const text = hash === null ? undefined : texts.get(hash)
        const after = text === undefined ? undefined : to(text)
        return after === undefined || after === text ? { hash } : { text: after }
      }
      const [base, now] = [next(row.base_hash), next(row.hash)]
      if ('hash' in base && 'hash' in now) continue
      const hashOf = (side: ReturnType<typeof next>) =>
        'text' in side ? fileHash(side.text as string) : side.hash
      const said = [base, now].flatMap((side) => ('text' in side ? [side.text as string] : []))
      await namingTexts(this.#db, { texts: said }, (tx) =>
        tx.q
          .updateTable('workspace_file')
          .set({ base_hash: hashOf(base), hash: hashOf(now) })
          .where('workspace_id', '=', Number(row.workspace_id))
          .where('path', '=', path)
          .execute(),
      )
    }
  }

  /**
   * Story 996: the workspace's files where Main now has the same types; `gone` are the paths
   * they had. Nobody's work: it doesn't count as the workspace being worked in.
   */
  async place(
    workspaceId: number,
    gone: Iterable<string>,
    files: ReadonlyArray<Pick<WorkspaceFileChange, 'path' | 'base' | 'now' | 'class'>>,
  ): Promise<void> {
    for (const { path } of files) heldToOnePlace(path)
    const hash = (text: string | null) => (text === null ? null : fileHash(text))
    await namingTexts(
      this.#db,
      { texts: files.flatMap(({ base, now }) => [base, now]) },
      async (tx) => {
        for (const paths of inChunks([...new Set([...gone, ...files.map(({ path }) => path)])]))
          await tx.q
            .deleteFrom('workspace_file')
            .where('workspace_id', '=', workspaceId)
            .where('path', 'in', paths)
            .execute()
        for (const some of inChunks(files))
          await tx.q
            .insertInto('workspace_file')
            .values(
              some.map(({ path, base, now, class: of }) => ({
                workspace_id: workspaceId,
                path,
                base_hash: hash(base),
                hash: hash(now),
                class: base === now ? null : of,
              })),
            )
            .execute()
      },
    )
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

  /** Removes every kept text nothing names, once the transaction this is in has committed. */
  collect(): Promise<void> {
    return collectTexts(this.#db)
  }
}
