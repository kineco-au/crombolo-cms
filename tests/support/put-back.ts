/** A database put back under the servers using it, as a restore does (story 1001). */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Db } from '@crombolo/data'

/** The database as it stands, but for SQLite's full-text tables: calling what it answers puts it back, for every connection. */
export async function savedDatabase(db: Db): Promise<() => Promise<void>> {
  if (db.dialect.name === 'postgres') return savedPostgres(db)
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-put-back-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'saved.sqlite')
  await db.exec(`VACUUM INTO '${file}'`)
  const tables = await db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%_fts%'",
  )
  return async () => {
    await db.exec(`ATTACH '${file}' AS saved`)
    await db.exec('PRAGMA foreign_keys = OFF')
    await db.transaction(async (tx) => {
      for (const { name } of tables) {
        await tx.exec(`DELETE FROM main."${name}"`)
        await tx.exec(`INSERT INTO main."${name}" SELECT * FROM saved."${name}"`)
      }
    })
    await db.exec('PRAGMA foreign_keys = ON')
    await db.exec('DETACH saved')
  }
}

async function savedPostgres(db: Db): Promise<() => Promise<void>> {
  const saved = `saved_${crypto.randomUUID().slice(0, 8)}`
  const [{ here } = { here: 'public' }] = await db.query<{ here: string }>(
    'SELECT current_schema() AS here',
  )
  const tables = await db.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
  )
  const sequences = await db.query<{ name: string; at: string | number | null }>(
    'SELECT sequencename AS name, last_value AS at FROM pg_sequences WHERE schemaname = current_schema()',
  )
  await db.exec(`CREATE SCHEMA "${saved}"`)
  for (const { name } of tables)
    await db.exec(`CREATE TABLE "${saved}"."${name}" AS TABLE "${here}"."${name}"`)
  return async () => {
    await db.transaction(async (tx) => {
      await tx.exec('SET LOCAL session_replication_role = replica')
      await tx.exec(`TRUNCATE ${tables.map(({ name }) => `"${name}"`).join(', ')}`)
      for (const { name } of tables) {
        const columns = await tx.query<{ name: string }>(
          `SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '${name}' AND is_generated = 'NEVER'`,
        )
        const all = columns.map((column) => `"${column.name}"`).join(', ')
        await tx.exec(
          `INSERT INTO "${name}" (${all}) OVERRIDING SYSTEM VALUE SELECT ${all} FROM "${saved}"."${name}"`,
        )
      }
      for (const { name, at } of sequences)
        await tx.exec(`SELECT setval('"${name}"', ${Number(at ?? 1)}, ${at !== null})`)
    })
    await db.exec(`DROP SCHEMA "${saved}" CASCADE`)
  }
}
