/**
 * Story 919: what goes to the recycle bin, or comes out of it, is live in no language, as the
 * item's own flag says. docs/data-model.md, "Out of the recycle bin".
 */
import type { Db } from '../database.ts'

/** Takes each language of a branch down, as unpublishing it does: by its path before it moves. */
export async function languagesDown(db: Db, branch: { id: number; path: string }): Promise<void> {
  await db.q
    .updateTable('document_culture_variation')
    .set({
      published: db.dialect.boolValue(false) as boolean,
      edited: db.dialect.boolValue(true) as boolean,
    })
    .where('published', '=', db.dialect.boolValue(true) as boolean)
    .where('node_id', 'in', (eb) =>
      eb
        .selectFrom('node')
        .select('id')
        .where((w) => w.or([w('id', '=', branch.id), w('path', 'like', `${branch.path},%`)])),
    )
    .execute()
}
