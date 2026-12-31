/**
 * The bytes of public files that workspaces, changes and undos name (story 1221): one row for each,
 * by the hash of its line, and where the media store has them. The bytes themselves are the
 * server's (`packages/server/src/public-bytes.ts`). docs/workspaces.md, "Public files".
 */
import { type PublicBytes, publicLine } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock, sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import { fileHash } from './kept-texts.ts'

export interface PublicBlob extends PublicBytes {
  /** Its key in the media store. */
  storedAs: string
}

/** What is read of kept bytes to decide whether they go. */
export interface BlobUse {
  hash: string
  storedAt: Date
  /** A workspace has them, or had them as it opened. */
  inWorkspace: boolean
  /** A change that was published, or is an undo, names them. */
  inChange: boolean
}

/** How long bytes nothing names are kept, for the change they were sent ahead of. */
export const UNNAMED_KEPT_MS = 24 * 60 * 60_000

/** The hashes of the bytes to let go. Pure. */
export const bytesToLetGo = (uses: readonly BlobUse[], now: Date): string[] =>
  uses
    .filter(
      ({ inWorkspace, inChange, storedAt }) =>
        !inWorkspace && !inChange && now.getTime() - storedAt.getTime() > UNNAMED_KEPT_MS,
    )
    .map(({ hash }) => hash)

const hashOf = (bytes: PublicBytes) => fileHash(publicLine(bytes))

const named = (table: 'workspace_file' | 'change_item', columns: readonly string[]) =>
  sql<number>`CASE WHEN ${sql.join(
    columns.map(
      (column) =>
        sql`public_blob.hash IN (SELECT ${sql.ref(column)} FROM ${sql.table(table)} WHERE ${sql.ref(column)} IS NOT NULL)`,
    ),
    sql` OR `,
  )} THEN 1 ELSE 0 END`

export class PublicBlobRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /**
   * Bytes just stored: answers the key to have them by, which is the one they were kept under
   * before where they were. Kept anew either way, for as long as bytes nothing names are.
   */
  async keep(bytes: PublicBytes, storedAs: string): Promise<string> {
    const row = await this.#db.q
      .insertInto('public_blob')
      .values({
        hash: hashOf(bytes),
        sha256: bytes.sha256,
        size: bytes.size,
        stored_as: storedAs,
        stored_at: DbDate.toDb(new Date()),
      })
      .onConflict((oc) =>
        oc.column('hash').doUpdateSet((eb) => ({
          stored_at: eb.ref('excluded.stored_at'),
          stored_as: eb.fn.coalesce('public_blob.stored_as', 'excluded.stored_as'),
        })),
      )
      .returning('stored_as')
      .executeTakeFirstOrThrow()
    return row.stored_as ?? storedAs
  }

  /** Bytes the store had lost, stored again under another key. */
  async storedAgain(bytes: PublicBytes, storedAs: string): Promise<void> {
    await this.#db.q
      .updateTable('public_blob')
      .set({ stored_as: storedAs })
      .where('hash', '=', hashOf(bytes))
      .execute()
  }

  /** Those of `bytes` that are kept, by SHA-256; each is kept anew, for a change on its way. */
  async held(bytes: readonly PublicBytes[]): Promise<Map<string, PublicBlob>> {
    const out = new Map<string, PublicBlob>()
    for (const some of inChunks([...new Set(bytes.map(hashOf))].sort()))
      for (const row of await this.#db.q
        .updateTable('public_blob')
        .set({ stored_at: DbDate.toDb(new Date()) })
        .where('hash', 'in', some)
        .returning(['sha256', 'size', 'stored_as'])
        .execute())
        if (row.stored_as !== null)
          out.set(row.sha256, {
            sha256: row.sha256,
            size: Number(row.size),
            storedAs: row.stored_as,
          })
    return out
  }

  /** Where these are, or undefined where they aren't kept. */
  async find(bytes: PublicBytes): Promise<PublicBlob | undefined> {
    const row = await this.#db.q
      .selectFrom('public_blob')
      .select('stored_as')
      .where('hash', '=', hashOf(bytes))
      .executeTakeFirst()
    return row?.stored_as ? { ...bytes, storedAs: row.stored_as } : undefined
  }

  /** The keys of every file kept, to tell what the store holds for none. */
  async storedKeys(): Promise<Set<string>> {
    const rows = await this.#db.q.selectFrom('public_blob').select('stored_as').execute()
    return new Set(rows.flatMap((row) => row.stored_as ?? []))
  }

  /**
   * Lets go the rows `bytesToLetGo` picks, answering the keys whose bytes may be deleted once this
   * has committed. One another transaction is naming is held by it, and stays.
   */
  async letGo(now = new Date()): Promise<string[]> {
    return this.#db.transaction(async (tx) => {
      const uses = () =>
        tx.q
          .selectFrom('public_blob')
          .select(['hash', 'stored_at'])
          .select(named('workspace_file', ['hash', 'base_hash']).as('in_workspace'))
          .select(named('change_item', ['before_hash', 'after_hash']).as('in_change'))
      const decided = (rows: Awaited<ReturnType<ReturnType<typeof uses>['execute']>>) =>
        bytesToLetGo(
          rows.map((row) => ({
            hash: row.hash,
            storedAt: DbDate.fromDb(row.stored_at) ?? now,
            inWorkspace: Number(row.in_workspace) === 1,
            inChange: Number(row.in_change) === 1,
          })),
          now,
        )
      const going = decided(await uses().execute())
      if (going.length === 0) return []
      const held: string[] = []
      for (const some of inChunks(going.sort()))
        held.push(
          ...(
            await tx.q
              .selectFrom('public_blob')
              .select('hash')
              .where('hash', 'in', some)
              .orderBy('hash')
              .$call(rowLock(tx, 'update skip locked'))
              .execute()
          ).map((row) => row.hash),
        )
      const out: string[] = []
      // Asked again now each is held: one named or kept anew while this looked stays.
      for (const some of inChunks(held)) {
        const still = decided(await uses().where('hash', 'in', some).execute())
        if (still.length === 0) continue
        const gone = await tx.q
          .deleteFrom('public_blob')
          .where('hash', 'in', still)
          .returning('stored_as')
          .execute()
        out.push(...gone.flatMap((row) => row.stored_as ?? []))
      }
      return out
    })
  }
}
