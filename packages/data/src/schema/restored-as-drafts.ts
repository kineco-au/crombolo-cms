/**
 * Migration 178 — what an earlier release took to the recycle bin, or out of it, kept each
 * language it was live in (story 919). Where the item itself is not live, none of them is; a
 * workspace that began on one since has the same marks. Nothing live is touched.
 */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_KEPT_BASES } from './kept-bases.ts'

export const STATE_RESTORED_AS_DRAFTS = '{5e9a20c7-0178-4b16-a3d4-c81f6b750178}'

export const restoredAsDraftsMigration: Migration = {
  from: STATE_KEPT_BASES,
  to: STATE_RESTORED_AS_DRAFTS,
  name: 'RestoredAsDrafts',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    const yes = db.dialect.boolValue(true) as boolean
    const no = db.dialect.boolValue(false) as boolean
    await db.q
      .updateTable('document_culture_variation')
      .set({ published: no, edited: yes })
      .where('published', '=', yes)
      .where('node_id', 'in', (eb) =>
        eb
          .selectFrom('document as d')
          .innerJoin('node as n', 'n.id', 'd.node_id')
          .select('d.node_id')
          .where('d.published', '=', no)
          .where('n.node_object_type', 'in', [ObjectTypes.Document, ObjectTypes.Element]),
      )
      .execute()

    /** A workspace's copies of an item that was live in no way in Main when it began. */
    const begunDown = db.q
      .updateTable('workspace_document_culture')
      .where('base_published', '=', yes)
      .where(({ exists, selectFrom }) =>
        exists(
          selectFrom('workspace_document as wd')
            .select('wd.node_id')
            .whereRef('wd.workspace_id', '=', 'workspace_document_culture.workspace_id')
            .whereRef('wd.node_id', '=', 'workspace_document_culture.node_id')
            .where('wd.base_published', '=', no),
        ),
      )
    // One published in the workspace has an event of its own.
    await begunDown
      .set({ published: no, edited: yes })
      .where('published', '=', yes)
      .where((eb) =>
        eb.or([
          eb('published_event_id', '=', eb.ref('base_published_event_id')),
          eb('published_event_id', 'is', null),
        ]),
      )
      .execute()
    await begunDown.set({ base_published: no }).execute()
  },
}
