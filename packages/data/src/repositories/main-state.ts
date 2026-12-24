/**
 * Where an item of Main's stands (story 789): what is served of it, where it is and who may see
 * it, read light enough to look at before and after a write, and told apart by its events.
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { grouped, inChunks } from '../read-ahead.ts'
import type { ContentKind, DocumentRepository } from './documents.ts'
import { PublicAccessRepository } from './public-access.ts'

export interface MainCulture {
  live: boolean
  event: number
  languageId: number
  name: string
}

export interface MainStamp {
  id: number
  key: string
  kind: ContentKind
  name: string
  parentId: number
  trashed: boolean
  /** Served to visitors; media and blueprints are once they are saved. */
  live: boolean
  /** The event served from, and the latest one. */
  event: number | null
  head: number | null
  access: string | null
  schedule: string | null
  cultures: Record<string, MainCulture>
}

const KIND_OF: Readonly<Record<string, ContentKind>> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.DocumentBlueprint]: 'blueprint',
}

const truthy = (value: unknown) => value === true || Number(value) === 1

/** Main's items by their nodes, as they stand; one a workspace made, or that is gone, is absent. */
export async function mainStamps(db: Db, ids: Iterable<number>): Promise<Map<number, MainStamp>> {
  const out = new Map<number, MainStamp>()
  for (const some of inChunks(new Set(ids))) {
    const nodes = await db.q
      .selectFrom('node as n')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select([
        'n.id',
        'n.unique_id',
        'n.node_object_type',
        'n.parent_id',
        'n.text',
        'n.trashed',
        'd.published',
      ])
      .where('n.id', 'in', some)
      .where('n.workspace_id', 'is', null)
      .execute()
    if (nodes.length === 0) continue
    const events = await db.q
      .selectFrom('content_version as v')
      .innerJoin('document_version as dv', 'dv.id', 'v.id')
      .select((eb) => ['v.node_id', 'dv.published', eb.fn.max('v.id').as('event')])
      .where('v.node_id', 'in', some)
      .where('v.workspace_id', 'is', null)
      .groupBy(['v.node_id', 'dv.published'])
      .execute()
    const heads = new Map<number, number>()
    const served = new Map<number, number>()
    for (const row of events) {
      const id = Number(row.node_id)
      heads.set(id, Math.max(heads.get(id) ?? 0, Number(row.event)))
      if (truthy(row.published)) served.set(id, Number(row.event))
    }
    const cultures = grouped(
      await db.q
        .selectFrom('document_culture_variation as c')
        .innerJoin('language as l', 'l.id', 'c.language_id')
        .select([
          'c.node_id',
          'c.language_id',
          'l.iso_code',
          'c.published',
          'c.published_event_id',
          'c.published_name',
          'c.name',
        ])
        .where('c.node_id', 'in', some)
        .orderBy('l.id')
        .execute(),
      (row) => Number(row.node_id),
    )
    const schedules = grouped(
      await db.q
        .selectFrom('content_schedule')
        .select(['node_id', 'language_id', 'action', 'date'])
        .where('node_id', 'in', some)
        .where('workspace_id', 'is', null)
        .orderBy('language_id')
        .orderBy('action')
        .execute(),
      (row) => Number(row.node_id),
    )
    const rules = await new PublicAccessRepository(db).rulesOfNodes(some)
    for (const row of nodes) {
      const kind = KIND_OF[String(row.node_object_type ?? '')]
      if (!kind) continue
      const id = Number(row.id)
      const trashed = truthy(row.trashed)
      const saved = kind === 'media' || kind === 'blueprint'
      const rule = rules.get(id)
      const times = schedules.get(id)
      out.set(id, {
        id,
        key: normaliseUuid(String(row.unique_id)),
        kind,
        name: String(row.text ?? ''),
        parentId: Number(row.parent_id),
        trashed,
        live: !trashed && (saved || truthy(row.published)),
        event: (saved ? heads.get(id) : served.get(id)) ?? null,
        head: heads.get(id) ?? null,
        access: rule ? JSON.stringify(rule) : null,
        schedule: times
          ? JSON.stringify(
              times.map((t) => [
                t.language_id === null ? null : Number(t.language_id),
                t.action,
                DbDate.fromDb(t.date)?.getTime() ?? null,
              ]),
            )
          : null,
        cultures: Object.fromEntries(
          (cultures.get(id) ?? []).map((c) => [
            String(c.iso_code),
            {
              live: !trashed && truthy(row.published) && truthy(c.published),
              event: Number(c.published_event_id ?? 0),
              languageId: Number(c.language_id),
              name: String((truthy(c.published) ? c.published_name : null) ?? c.name ?? ''),
            },
          ]),
        ),
      })
    }
  }
  return out
}

/**
 * What `stamp` serves, by a merge's fields: its values and its names. With `asSaved`, what it
 * would serve published as it was last saved.
 */
export async function mainFields(
  db: Db,
  documents: DocumentRepository,
  stamp: MainStamp,
  asSaved = false,
): Promise<Map<string, unknown>> {
  const event = asSaved ? stamp.head : stamp.event
  if (event === null || (!asSaved && !stamp.live)) return new Map()
  const cultures = Object.entries(stamp.cultures).filter(([, c]) => asSaved || c.live)
  const fields = await documents.ofKind(stamp.kind).servedFields(
    stamp.id,
    event,
    cultures.map(([, c]) => ({ languageId: c.languageId, eventId: asSaved ? event : c.event })),
  )
  if (cultures.length > 0) for (const [iso, c] of cultures) fields.set(`@name:${iso}`, c.name)
  else {
    const row = await db.q
      .selectFrom('content_version')
      .select('text')
      .where('id', '=', event)
      .executeTakeFirst()
    fields.set('@name', String(row?.text ?? stamp.name))
  }
  return fields
}

/** The items served directly beneath these nodes, by node: the names each is at that address by. */
export async function namesBeneath(
  db: Db,
  parents: Iterable<number>,
): Promise<Map<number, { key: string; parentId: number; names: string[] }>> {
  const out = new Map<number, { key: string; parentId: number; names: string[] }>()
  for (const some of inChunks(new Set(parents))) {
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .innerJoin('content_version as v', 'v.node_id', 'n.id')
      .innerJoin('document_version as dv', 'dv.id', 'v.id')
      .leftJoin('document_culture_variation as c', 'c.node_id', 'n.id')
      .select(['n.id', 'n.unique_id', 'n.parent_id', 'v.text', 'c.published_name', 'c.name'])
      .where('n.parent_id', 'in', some)
      .where('n.node_object_type', '=', ObjectTypes.Document)
      .where('d.published', '=', db.dialect.boolValue(true) as boolean)
      .where('dv.published', '=', db.dialect.boolValue(true) as boolean)
      .execute()
    for (const row of rows) {
      const id = Number(row.id)
      const name = String(row.published_name ?? row.name ?? row.text ?? '').toLowerCase()
      const held = out.get(id)
      if (held) held.names.push(name)
      else
        out.set(id, {
          key: normaliseUuid(String(row.unique_id)),
          parentId: Number(row.parent_id),
          names: [name],
        })
    }
  }
  return out
}
