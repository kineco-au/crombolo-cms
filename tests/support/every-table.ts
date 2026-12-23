/** Looks for words in every table there is, whatever a story adds. */
import type { Db } from '@crombolo/data'

/** The tables with a row that holds any of `words`, any case. */
export async function tablesHolding(db: Db, ...words: string[]): Promise<string[]> {
  const tables = await db.query<{ name: string }>(
    db.dialect.name === 'postgres'
      ? "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
      : "SELECT name FROM sqlite_master WHERE type = 'table'",
  )
  const holding: string[] = []
  for (const { name } of tables) {
    const rows = JSON.stringify(await db.query(`SELECT * FROM "${name}"`)).toLowerCase()
    if (words.some((word) => rows.includes(word.toLowerCase()))) holding.push(name)
  }
  return holding.sort()
}
