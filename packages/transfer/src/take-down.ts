/** Story 836: what is live here that the file a site is replaced with has unpublished. */
import { normaliseUuid, ObjectTypes, variesByCulture } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import type { BundleManifest, BundleNode } from './model.ts'

/** A page or Library item a replace takes down: whole where `cultures` is null, else in those languages. */
export interface TakenDown {
  key: string
  kind: 'document' | 'element'
  name: string
  cultures: string[] | null
}

/** What a file says of a page or Library item: the languages it is live in, null for one in none. */
export interface SaidLive {
  key: string
  live: ReadonlyArray<string | null>
  name?: string
}

/** Whether a file says what was live. One of drafts from before 0.111.0 doesn't. Pure. */
export const saysWhatWasLive = (manifest: Pick<BundleManifest, 'snapshot' | 'saysLive'>): boolean =>
  manifest.snapshot !== 'drafts' || manifest.saysLive === true

/** What a file's nodes say is live, page by page and Library item by Library item. Pure. */
export const saidLive = (nodes: readonly BundleNode[]): SaidLive[] =>
  nodes.flatMap((node) =>
    node.kind === 'document' || node.kind === 'element'
      ? [
          {
            key: node.key,
            live: node.variants.filter((v) => v.published).map((v) => v.culture),
            name: node.variants[0]?.name,
          },
        ]
      : [],
  )

/**
 * What comes down of a page live in `here`, none for one in no language, where the file has it
 * live in `file`. A mandatory language takes the whole page with it, as unpublishing one does.
 * Pure.
 */
export function comesDown(
  here: readonly string[],
  file: ReadonlyArray<string | null>,
  mandatory: ReadonlySet<string>,
): { cultures: string[] | null } | undefined {
  if (file.length === 0) return { cultures: null }
  if (here.length === 0 || file.includes(null)) return undefined
  const live = new Set(file.map((culture) => culture?.toLowerCase()))
  const down = here.filter((culture) => !live.has(culture.toLowerCase()))
  if (down.length === 0) return undefined
  const whole =
    down.length === here.length || down.some((culture) => mandatory.has(culture.toLowerCase()))
  return { cultures: whole ? null : down }
}

const KINDS: Record<string, TakenDown['kind']> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Element]: 'element',
}

/** What is live in Main of what the file has unpublished, by name. Read-only. */
export async function takenDownBy(db: Db, said: readonly SaidLive[]): Promise<TakenDown[]> {
  const [yes, no] = [db.dialect.boolValue(true) as boolean, db.dialect.boolValue(false) as boolean]
  const rows = await db.q
    .selectFrom('node as n')
    .innerJoin('document as d', 'd.node_id', 'n.id')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
    .select(['n.id', 'n.unique_id', 'n.text', 'n.node_object_type', 't.variations'])
    .where('n.node_object_type', 'in', Object.keys(KINDS))
    .where('n.workspace_id', 'is', null)
    .where('n.trashed', '=', no)
    .where('d.published', '=', yes)
    .execute()
  const cultures = new Map<number, string[]>()
  for (const row of await db.q
    .selectFrom('document_culture_variation as v')
    .innerJoin('language as l', 'l.id', 'v.language_id')
    .select(['v.node_id', 'l.iso_code'])
    .where('v.published', '=', yes)
    .orderBy('l.id')
    .execute()) {
    const id = Number(row.node_id)
    cultures.set(id, [...(cultures.get(id) ?? []), String(row.iso_code)])
  }
  const mandatory = new Set(
    (
      await db.q.selectFrom('language').select('iso_code').where('is_mandatory', '=', yes).execute()
    ).map((row) => String(row.iso_code).toLowerCase()),
  )
  const live = new Map(rows.map((row) => [normaliseUuid(String(row.unique_id)), row]))
  return said.flatMap(({ key, live: file, name }) => {
    const row = live.get(normaliseUuid(key))
    if (!row) return []
    const here = variesByCulture(Number(row.variations ?? 0))
      ? (cultures.get(Number(row.id)) ?? [])
      : []
    const down = comesDown(here, file, mandatory)
    return down
      ? [
          {
            key: normaliseUuid(key),
            kind: KINDS[String(row.node_object_type).toLowerCase()] ?? 'document',
            name: name ?? row.text ?? key,
            ...down,
          },
        ]
      : []
  })
}
