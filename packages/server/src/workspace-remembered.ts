/**
 * What an approval, a time or a rejection remembers of a workspace, kept true where the workspace
 * changed by nobody's hand: a group renamed, or a type Main moved (story 996).
 */
import { answersHeld, type Db, sideSaid, type WorkspaceFileChange } from '@crombolo/data'
import { shownPath } from './workspace-marks.ts'
import { workflowKindOfFile } from './workspace-requests.ts'

/** What an item's mark was made of: the same as long as nothing in it changed. */
export const versionOf = (facts: readonly unknown[]): string =>
  new Bun.CryptoHasher('sha1').update(JSON.stringify(facts)).digest('hex').slice(0, 16)

/** A workspace scheduled or approved as it held `before` was so as it holds `after`. */
export async function holdsStillStand(
  tx: Db,
  id: number,
  before: string,
  after: string,
): Promise<void> {
  if (before === after) return
  await tx.q
    .updateTable('workspace')
    .set({ go_live_holds: after })
    .where('id', '=', id)
    .where('go_live_holds', '=', before)
    .execute()
  await tx.q
    .updateTable('workspace_request')
    .set({ approved_holds: after })
    .where('workspace_id', '=', id)
    .where('approved_holds', '=', before)
    .execute()
}

/** The marks people gave files, on the same files where they are now. */
export async function marksMoved(
  tx: Db,
  id: number,
  files: ReadonlyArray<{ was: WorkspaceFileChange; is: WorkspaceFileChange }>,
): Promise<void> {
  for (const { was, is } of files) {
    const kind = workflowKindOfFile(was.path)
    const said = (change: WorkspaceFileChange) => versionOf([sideSaid(change, 'now')])
    if (!kind || (was.path === is.path && was.now === is.now)) continue
    await tx.q
      .updateTable('workspace_mark')
      .set({ item_key: shownPath(is.path), version: said(is) })
      .where('workspace_id', '=', id)
      .where('item_kind', '=', kind)
      .where('item_key', '=', shownPath(was.path))
      .where('version', '=', said(was))
      .execute()
  }
}

/** The answers given to files' conflicts, by where the files are now. */
export async function answersMoved(
  tx: Db,
  id: number,
  moved: ReadonlyMap<string, string>,
): Promise<void> {
  const row = await tx.q
    .selectFrom('workspace')
    .select('go_live_answers')
    .where('id', '=', id)
    .executeTakeFirst()
  const answers = row ? answersHeld(row) : []
  const at = (a: (typeof answers)[number]) => (a.kind === 'file' && moved.get(a.key)) || a.key
  if (answers.every((a) => at(a) === a.key)) return
  await tx.q
    .updateTable('workspace')
    .set({ go_live_answers: JSON.stringify(answers.map((a) => ({ ...a, key: at(a) }))) })
    .where('id', '=', id)
    .execute()
}
