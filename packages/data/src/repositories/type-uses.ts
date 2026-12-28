/** What a site's text and open workspaces use of a type (story 972). */
import { normaliseUuid } from '@crombolo/core'
import { sql } from 'kysely'
import type { Db } from '../database.ts'
import { ReferenceRepository } from './references.ts'

/** Whether anything stored, old versions included, has a block of a type. */
export async function anyBlockOf(db: Db, typeKey: string): Promise<boolean> {
  const rows = await db.q
    .selectFrom('property_value')
    .select('id')
    .where((eb) =>
      eb(eb.fn<string>('lower', ['text_value']), 'like', `%${normaliseUuid(typeKey)}%`),
    )
    .limit(1)
    .execute()
  return rows.length > 0
}

const sameSlot = sql<boolean>`later.node_id = v.node_id
  and later.property_type_id = v.property_type_id
  and later.id > v.id
  and coalesce(later.language_id, -1) = coalesce(v.language_id, -1)
  and coalesce(later.segment, '') = coalesce(v.segment, '')
  and coalesce(later.environment, '') = coalesce(v.environment, '')`

/**
 * The items with a block of a type in what is edited or published now: Main's and every open
 * workspace's, or one workspace's own view.
 */
export async function itemsWithBlocksOf(
  db: Db,
  typeKey: string,
  workspace?: number,
): Promise<Array<{ id: number; name: string }>> {
  if (workspace !== undefined) {
    const { items } = await new ReferenceRepository(db, { workspace }).referencedBy(
      typeKey,
      0,
      Number.MAX_SAFE_INTEGER,
    )
    return items.map(({ id, name }) => ({ id, name: name ?? '' }))
  }
  const yes = db.dialect.boolValue(true) as boolean
  const rows = await db.q
    .selectFrom('property_value as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .select(['n.id', 'n.text'])
    .distinct()
    .where('p.retired_at', 'is', null)
    .where((eb) =>
      eb(eb.fn<string>('lower', ['v.text_value']), 'like', `%${normaliseUuid(typeKey)}%`),
    )
    .where((eb) =>
      eb.or([
        eb('v.is_current', '=', yes),
        eb.and([
          eb('v.workspace_id', 'is', null),
          eb.exists(
            eb
              .selectFrom('content_version as cv')
              .innerJoin('document_version as dv', 'dv.id', 'cv.id')
              .select('cv.id')
              .whereRef('cv.node_id', '=', 'v.node_id')
              .where('dv.published', '=', yes)
              .whereRef('v.event_id', '<=', 'cv.id')
              .where((live) =>
                live.not(
                  live.exists(
                    live
                      .selectFrom('property_value as later')
                      .select('later.id')
                      .where(sameSlot)
                      .where('later.workspace_id', 'is', null)
                      .whereRef('later.event_id', '<=', 'cv.id'),
                  ),
                ),
              ),
          ),
        ]),
        eb.and([
          eb(
            'v.workspace_id',
            'in',
            eb.selectFrom('workspace').select('id').where('state', '=', 'open'),
          ),
          eb.not(
            eb.exists(
              eb
                .selectFrom('property_value as later')
                .select('later.id')
                .where(sameSlot)
                .whereRef('later.workspace_id', '=', 'v.workspace_id'),
            ),
          ),
        ]),
      ]),
    )
    .orderBy('n.id')
    .execute()
  return rows.map((row) => ({ id: Number(row.id), name: String(row.text ?? '') }))
}

export interface WorkspaceTypeUse {
  how: 'allowed child' | 'composition' | 'block'
  name: string
  workspace: { id: number; name: string }
}

/** What open workspaces' own types and data types name of a type of Main's. */
export async function workspaceTypesUsing(db: Db, typeKey: string): Promise<WorkspaceTypeUse[]> {
  const key = normaliseUuid(typeKey)
  const ids = db.q
    .selectFrom('content_type as t')
    .innerJoin('node as tn', 'tn.id', 't.node_id')
    .select('t.node_id')
    .where((eb) => eb.or([eb('tn.unique_id', '=', key), eb('t.origin_key', '=', key)]))
  const types = () =>
    db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .innerJoin('workspace as w', 'w.id', 'ct.workspace_id')
      .select(['n.text', 'w.id', 'w.name'])
      .where('w.state', '=', 'open')
      .where('ct.retired_at', 'is', null)
      .where((eb) => eb.or([eb('ct.origin_key', 'is', null), eb('ct.origin_key', '!=', key)]))
      .orderBy('n.text')
  const composed = await types()
    .innerJoin('content_type_composition as c', 'c.child_content_type_id', 'ct.node_id')
    .where('c.parent_content_type_id', 'in', ids)
    .execute()
  const beneath = await types()
    .innerJoin('content_type_allowed_child as a', 'a.content_type_id', 'ct.node_id')
    .where('a.allowed_content_type_id', 'in', ids)
    .execute()
  const offering = await db.q
    .selectFrom('data_type as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .innerJoin('workspace as w', 'w.id', 'd.workspace_id')
    .select(['n.text', 'w.id', 'w.name'])
    .where('w.state', '=', 'open')
    .where('d.retired_at', 'is', null)
    .where((eb) => eb(eb.fn<string>('lower', ['d.config']), 'like', `%${key}%`))
    .orderBy('n.text')
    .execute()
  const uses = (how: WorkspaceTypeUse['how'], rows: typeof offering): WorkspaceTypeUse[] =>
    rows.map((row) => ({
      how,
      name: String(row.text ?? ''),
      workspace: { id: Number(row.id), name: String(row.name) },
    }))
  return [
    ...uses('composition', composed),
    ...uses('allowed child', beneath),
    ...uses('block', offering),
  ]
}
