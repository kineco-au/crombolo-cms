/** What an item's versions in Main hold, for a text an undo doesn't put back (story 1119). */
import { type Db, DocumentRepository } from '@crombolo/data'

/** The names and texts of an item's versions in Main, each once. */
export async function inVersions(
  db: Db,
  key: string,
  kind: 'document' | 'media' | 'element' = 'document',
): Promise<string[]> {
  const versions = await db.q
    .selectFrom('content_version as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .select('v.id')
    .where('n.unique_id', '=', key)
    .where('v.workspace_id', 'is', null)
    .execute()
  const repo = new DocumentRepository(db, { kind })
  const held = new Set<string>()
  for (const { id } of versions) {
    const document = (await repo.atVersion(String(id)))?.document
    for (const { name } of document?.variants ?? []) held.add(name)
    for (const { value } of document?.values ?? []) if (typeof value === 'string') held.add(value)
  }
  return [...held]
}
