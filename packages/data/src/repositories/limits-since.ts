/**
 * Whether who may see an item in the recycle bin has changed since it went there (story 934), for
 * a change of an earlier release, which kept nothing of it. docs/changes.md, "Who may see what
 * comes back".
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { PagePlace } from './changes.ts'
import { ACCESS_PREFIX, type ChangeItem, ChangeRepository, PLACE_PREFIX } from './changes.ts'
import { NodeRepository } from './nodes.ts'
import { SETTINGS_MEDIA_ACCESS_FILE } from './site-files.ts'

const RULE_ACTIONS = ['AddPublicAccess', 'SetPublicAccess', 'RemovePublicAccess']
const MOVE_ACTIONS = ['Move', 'Restore']

export interface LimitsSince {
  /** A rule on it or above it was changed, or nothing kept can tell. */
  changed: boolean
  /** Where what it goes back beneath stood when it went, for what has moved since. */
  stoodUnder: string[]
}

const UNTOLD: LimitsSince = { changed: true, stoodUnder: [] }

const idsIn = (path: string) =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

/** The items whose lines of the media access file are not the same. Pure. */
function linesApart(before: string | null, after: string | null): string[] {
  const read = (text: string | null) =>
    new Map(
      (text ?? '').split('\n').flatMap((line): Array<[string, string]> => {
        if (!line.trim()) return []
        const { key } = JSON.parse(line) as { key?: string }
        return typeof key === 'string' ? [[key, line]] : []
      }),
    )
  const [was, now] = [read(before), read(after)]
  return [...new Set([...was.keys(), ...now.keys()])]
    .filter((key) => was.get(key) !== now.get(key))
    .map((key) => normaliseUuid(key.slice(key.indexOf(':') + 1)))
}

/** Asks it of one item after another; `except` is the change being undone. */
export function limitsSince(db: Db, except?: string): (key: string) => Promise<LimitsSince> {
  const nodes = new NodeRepository(db)
  const changes = new ChangeRepository(db)

  /** What each change that ended since a time holds at some paths. */
  const recorded = async (from: Date, paths: readonly string[]): Promise<ChangeItem[]> => {
    const at = DbDate.toDb(from)
    const runs = await db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select('i.run_id')
      .distinct()
      .where('i.path', 'in', paths)
      .where((eb) => eb.or([eb('r.started_at', '>=', at), eb('r.finished_at', '>=', at)]))
      .$if(except !== undefined, (q) => q.where('i.run_id', '<>', except as string))
      .execute()
    const out: ChangeItem[] = []
    for (const run of runs)
      for (const item of await changes.itemsOf(String(run.run_id), { pages: true }))
        if (paths.includes(item.path)) out.push(item)
    return out
  }
  /** What was done to some items since a time, as the audit log has it, a workspace's own left out. */
  const logged = async (from: Date, keys: readonly string[], said: 'rule' | 'media' | 'move') => {
    const rows = await db.q
      .selectFrom('audit_entry')
      .select('entity_key')
      .distinct()
      .where('entity_key', 'in', keys)
      .where('occurred_at', '>=', DbDate.toDb(from))
      .where((eb) =>
        eb.or([eb('detail', 'is', null), eb('detail', 'not like', 'In the workspace "%')]),
      )
      .$if(said === 'rule', (q) => q.where('action', 'in', RULE_ACTIONS))
      .$if(said === 'move', (q) => q.where('action', 'in', MOVE_ACTIONS))
      .$if(said === 'media', (q) => q.where('entity_type', '=', 'MediaAccess'))
      .execute()
    return rows.map((row) => normaliseUuid(String(row.entity_key)))
  }
  const known = new Map<number, Promise<{ from: Date; under: number[] } | undefined>>()
  /** When an item went to the bin and from where, undefined where that can't be told. */
  const went = async (top: number) => {
    const row = await db.q
      .selectFrom('document as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .leftJoin('node as p', 'p.id', 'd.original_parent_id')
      .select(['d.trashed_date', 'd.original_parent_id', 'n.unique_id', 'p.path'])
      .where('d.node_id', '=', top)
      .executeTakeFirst()
    const from = DbDate.fromDb(row?.trashed_date)
    if (!row || !from) return undefined
    // The log is aged out: whether it still goes back to then.
    const there = await db.q
      .selectFrom('audit_entry')
      .select('id')
      .where((eb) =>
        eb.or([
          eb('occurred_at', '<', DbDate.toDb(from)),
          eb.and([
            eb('entity_key', '=', normaliseUuid(String(row.unique_id))),
            eb('action', '=', 'Trash'),
          ]),
        ]),
      )
      .limit(1)
      .executeTakeFirst()
    return there && { from, under: row.path === null ? [] : idsIn(String(row.path)) }
  }

  return async (key) => {
    const node = await nodes.byKey(key)
    if (!node?.trashed) return { changed: false, stoodUnder: [] }
    const media = node.objectType === ObjectTypes.Media
    const own = idsIn(node.path)
    const [top] = own
    if (top === undefined) return UNTOLD
    const asked = known.get(top) ?? went(top)
    known.set(top, asked)
    const at = await asked
    if (!at) return UNTOLD
    const { from } = at

    const ruleChanged = async (ids: readonly number[]) => {
      const keys = (await nodes.byIds(ids)).map((row) => normaliseUuid(row.key))
      if (keys.length === 0) return false
      if ((await logged(from, keys, media ? 'media' : 'rule')).length > 0) return true
      if (!media)
        return (
          (
            await recorded(
              from,
              keys.map((each) => `${ACCESS_PREFIX}${each}`),
            )
          ).length > 0
        )
      const files = await recorded(from, [SETTINGS_MEDIA_ACCESS_FILE])
      return files.some((file) => linesApart(file.before, file.after).some((k) => keys.includes(k)))
    }
    if (await ruleChanged([...own, ...at.under])) return UNTOLD

    const above = (await nodes.byIds(at.under)).map((row) => normaliseUuid(row.key))
    if (above.length === 0) return { changed: false, stoodUnder: [] }
    const places = await recorded(
      from,
      above.map((each) => `${PLACE_PREFIX}${each}`),
    )
    const said = new Set(places.map((item) => item.path.slice(PLACE_PREFIX.length)))
    if ((await logged(from, above, 'move')).some((each) => !said.has(each))) return UNTOLD
    const stoodUnder: string[] = []
    for (const item of places) {
      const [was, now] = [item.before, item.after].map((text) => JSON.parse(text ?? 'null')) as [
        PagePlace | null,
        PagePlace | null,
      ]
      if (!was || (was.parentKey === now?.parentKey && !was.trashed)) continue
      if (was.trashed) return UNTOLD
      if (was.parentKey === null) continue
      const parent = await nodes.byKey(was.parentKey)
      if (!parent || parent.trashed || (await ruleChanged(idsIn(parent.path)))) return UNTOLD
      stoodUnder.push(normaliseUuid(parent.key))
    }
    return { changed: false, stoodUnder }
  }
}
