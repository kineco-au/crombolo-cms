/** Looks for words in every table there is, whatever a story adds (stories 752, 764). */
import type { Db } from '@crombolo/data'

/** The tables with a row that holds any of `words`, any case; SQLite's full-text tables left out. */
export async function tablesHolding(db: Db, ...words: string[]): Promise<string[]> {
  const tables = await db.query<{ name: string }>(
    db.dialect.name === 'postgres'
      ? "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'"
      : "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%_fts%'",
  )
  const holding: string[] = []
  for (const { name } of tables) {
    const rows = JSON.stringify(await db.query(`SELECT * FROM "${name}"`)).toLowerCase()
    if (words.some((word) => rows.includes(word.toLowerCase()))) holding.push(name)
  }
  return holding.sort()
}
