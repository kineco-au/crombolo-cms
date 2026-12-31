/**
 * The shop's tokens for a customer's sign-in (story 573), sealed by the caller: this
 * stores and finds them, and never sees them in the clear.
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export interface CustomerSignInRow {
  key: string
  memberKey: string
  accessSealed: string
  refreshSealed: string | undefined
  /** The ID token, for signing out of the shop; undefined for a sign-in made before it was kept. */
  idSealed: string | undefined
  expiresAt: Date | undefined
  createdAt: Date
}

export class CustomerSignInRepository {
  constructor(private readonly db: Db) {}

  async byKey(key: string): Promise<CustomerSignInRow | undefined> {
    const row = await this.db.q
      .selectFrom('commerce_customer_sign_in')
      .selectAll()
      .where('key', '=', key)
      .executeTakeFirst()
    if (!row) return undefined
    return {
      key: row.key,
      memberKey: row.member_key,
      accessSealed: row.access_sealed,
      refreshSealed: row.refresh_sealed ?? undefined,
      idSealed: row.id_sealed ?? undefined,
      expiresAt: DbDate.fromDb(row.expires_at),
      createdAt: DbDate.fromDb(row.created_at) ?? new Date(0),
    }
  }

  /** Every sign-in's sealed tokens, for what was sealed with another secret (story 1267). */
  async sealed(): Promise<{ memberKey: string; tokens: string[] }[]> {
    const rows = await this.db.q
      .selectFrom('commerce_customer_sign_in')
      .select(['member_key', 'access_sealed', 'refresh_sealed', 'id_sealed'])
      .orderBy('created_at')
      .execute()
    return rows.map((row) => ({
      memberKey: row.member_key,
      tokens: [row.access_sealed, row.refresh_sealed, row.id_sealed].filter((t) => t !== null),
    }))
  }

  async create(row: Omit<CustomerSignInRow, 'key' | 'createdAt'>): Promise<string> {
    const key = crypto.randomUUID()
    await this.db.q
      .insertInto('commerce_customer_sign_in')
      .values({
        key,
        member_key: row.memberKey,
        access_sealed: row.accessSealed,
        refresh_sealed: row.refreshSealed ?? null,
        id_sealed: row.idSealed ?? null,
        expires_at: row.expiresAt ? DbDate.toDb(row.expiresAt) : null,
        created_at: DbDate.toDb(new Date()),
      })
      .execute()
    return key
  }

  /** New tokens after a refresh; the ID token is kept where there is no new one. */
  async update(
    key: string,
    tokens: Pick<CustomerSignInRow, 'accessSealed' | 'refreshSealed' | 'idSealed' | 'expiresAt'>,
  ): Promise<void> {
    await this.db.q
      .updateTable('commerce_customer_sign_in')
      .set({
        access_sealed: tokens.accessSealed,
        refresh_sealed: tokens.refreshSealed ?? null,
        ...(tokens.idSealed ? { id_sealed: tokens.idSealed } : {}),
        expires_at: tokens.expiresAt ? DbDate.toDb(tokens.expiresAt) : null,
      })
      .where('key', '=', key)
      .execute()
  }

  async remove(key: string): Promise<void> {
    await this.db.q.deleteFrom('commerce_customer_sign_in').where('key', '=', key).execute()
  }

  /** Every sign-in begun before `before`, which no ticket can still name; how many went. */
  async removeBefore(before: Date): Promise<number> {
    const result = await this.db.q
      .deleteFrom('commerce_customer_sign_in')
      .where('created_at', '<', DbDate.toDb(before))
      .executeTakeFirst()
    return Number(result.numDeletedRows ?? 0)
  }
}
