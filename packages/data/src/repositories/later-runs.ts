/**
 * What stands in the way of undoing a run (stories 956 and 957): the runs that have changed the same
 * items since and still count, and whether an item is as the run left it. docs/changes.md,
 * "One after the other".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import {
  ACCESS_PREFIX,
  ChangeRepository,
  EDIT_WINDOW_MS,
  MEDIA_ACCESS_PREFIX,
  type PagePlace,
  PLACE_PREFIX,
} from './changes.ts'
import { type Difference, differencesOf, type SinceLeft, stateSince } from './differs-since.ts'
import type { DocumentRepository } from './documents.ts'
import { NodeRepository } from './nodes.ts'
import { binnedIn } from './removed-below.ts'
import { type FamilyRun, familyOf } from './run-family.ts'
import { keptServed, type ServedLanguage } from './served-before.ts'

const byTime = (a: FamilyRun, b: FamilyRun) =>
  a.startedAt.getTime() - b.startedAt.getTime() || a.depth - b.depth

/** What holds an item that is in nothing. */
const ROOT_ID = -1

/** The kinds a run records folders as. */
const FOLDERS = new Set(['element-folder', 'blueprint-folder'])

type PagesOf = (kind: string) => DocumentRepository | undefined

/**
 * The later runs that count, by item, each its family's newest that stands. One undone since does
 * not, nor does what undid it: together they changed nothing. So a run and its reverts count only
 * where what the first of them did is here now and was not when this run began, or the other way.
 * One undone in a workspace stands beside what that published, so an item they left as the run did
 * has none that counts.
 */
export async function laterRuns(
  db: Db,
  runId: string,
  pagesOf: PagesOf,
): Promise<Map<string, Set<string>>> {
  const own = await familyOf(db, runId)
  const self = own.find((run) => run.id === runId)
  const out = new Map<string, Set<string>>()
  if (!self) return out
  const rows = await db.q
    .selectFrom('content_transfer_change as mine')
    .innerJoin('content_transfer_change as theirs', 'theirs.node_key', 'mine.node_key')
    .innerJoin('content_transfer_run as later', 'later.id', 'theirs.run_id')
    .innerJoin('content_transfer_run as self', 'self.id', 'mine.run_id')
    .select(['later.id', 'later.change_kind', 'mine.node_key'])
    .distinct()
    .where('mine.run_id', '=', runId)
    .whereRef('theirs.run_id', '<>', 'mine.run_id')
    .whereRef('later.started_at', '>=', 'self.started_at')
    .where('later.status', '=', 'applied')
    .execute()
  const known = new Map<string, string | undefined>(own.map((run) => [run.id, undefined]))
  const publishedSince = new Set<string>()
  for (const { id, change_kind, node_key } of rows) {
    if (change_kind === 'merge') publishedSince.add(normaliseUuid(String(node_key)))
    const later = String(id)
    if (!known.has(later)) {
      const family = await familyOf(db, later)
      const counts = countsSince(family, self)
      for (const run of family) known.set(run.id, counts)
    }
    const counts = known.get(later)
    if (!counts) continue
    const key = normaliseUuid(String(node_key))
    out.set(key, (out.get(key) ?? new Set()).add(counts))
  }
  // Only a workspace's publish puts an item back beside a change that still stands.
  for (const key of publishedSince)
    if (out.has(key) && (await putBackSince(db, runId, key, pagesOf))) out.delete(key)
  return out
}

/**
 * Whether a later edit goes on from one its author had open as the run began, with no pause past
 * the window: one the run closed early, by taking a page of it.
 */
export async function editGoesOn(db: Db, runId: string, laterId: string): Promise<boolean> {
  const read = db.q
    .selectFrom('content_transfer_run')
    .select(['id', 'change_kind', 'made_by', 'started_at', 'finished_at'])
  const [run, later] = await Promise.all(
    [runId, laterId].map((id) => read.where('id', '=', id).executeTakeFirst()),
  )
  const began = DbDate.fromDb(run?.started_at)
  if (!began || later?.change_kind !== 'edit' || !later.made_by) return false
  const edits = await read
    .where('change_kind', '=', 'edit')
    .where('made_by', '=', later.made_by)
    .where('started_at', '<', later.started_at)
    .orderBy('started_at', 'desc')
    .execute()
  let next = DbDate.fromDb(later.started_at) as Date
  for (const edit of edits) {
    const [from, to] = [DbDate.fromDb(edit.started_at), DbDate.fromDb(edit.finished_at)]
    if (!from || !to || next.getTime() - to.getTime() > EDIT_WINDOW_MS) return false
    if (from <= began) return true
    next = from
  }
  return false
}

/**
 * Whether an item is served, stands and is closed as a run left it, though others changed it since.
 * With `placed`, only where one of them says where it was.
 */
export async function putBackSince(
  db: Db,
  runId: string,
  key: string,
  pagesOf: PagesOf,
  { placed = false } = {},
): Promise<boolean> {
  const since = await sinceLeft(db, runId, key, pagesOf)
  if (since === undefined || (placed && !since.placeSaid) || differencesOf(since).length > 0)
    return false
  return !(await fuller(db, runId, key))
}

/** Whether the recycle bin holds something below an item that the run did not put there with it. */
async function fuller(db: Db, runId: string, key: string): Promise<boolean> {
  const nodes = new NodeRepository(db, { mainOnly: true })
  const node = await nodes.byKey(key)
  if (!node?.trashed) return false
  const below = await nodes.below(node, [node.objectType as string])
  if (below.length === 0) return false
  const kept = binnedIn(await new ChangeRepository(db).itemsOf(runId, { pages: true }))
  const own = await db.q
    .selectFrom('content_transfer_change')
    .select('node_key')
    .where('run_id', '=', runId)
    .execute()
  const went = new Set([...kept.keys(), ...own.map((row) => normaliseUuid(String(row.node_key)))])
  return below.some((each) => !went.has(normaliseUuid(each.key)))
}

/** What of an item is not as a run left it; its text where that can't be told apart. */
export async function differsSince(
  db: Db,
  runId: string,
  key: string,
  pagesOf: PagesOf,
): Promise<Difference[]> {
  const since = await sinceLeft(db, runId, key, pagesOf)
  const differs = since ? differencesOf(since) : []
  return differs.length > 0 ? differs : ['text']
}

/** What an item is now against what a run left of it; undefined where nothing kept says. */
async function sinceLeft(
  db: Db,
  runId: string,
  key: string,
  pagesOf: PagesOf,
): Promise<(SinceLeft & { placeSaid: boolean }) | undefined> {
  const rows = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select(['c.id', 'c.run_id', 'c.kind', 'c.action', 'c.event_id', 'c.before_event_id'])
    .where('c.node_key', '=', key)
    .where('r.status', 'in', ['applied', 'reverted'])
    .orderBy('r.started_at')
    .orderBy('c.id')
    .execute()
  const own = rows.findIndex((row) => String(row.run_id) === runId)
  const [mine, next] = [rows[own], rows[own + 1]]
  const pages = mine && pagesOf(String(mine.kind))
  const binned = mine?.action === 'recycle'
  if (mine && FOLDERS.has(String(mine.kind))) return folderSinceLeft(db, runId, key, binned)
  const left = binned ? mine.before_event_id : mine?.event_id
  if (!pages || !mine || !next || left == null) return undefined
  const node = await pages.nodes.byKey(key)
  const now = await pages.eventMarkers(key)
  if (!node || !now?.head) return undefined
  const asLeft =
    Number(next.before_event_id) === Number(left) &&
    (await isAsLeft(db, key, now.head, Number(left), pages))
  const was = (await keptServed(db, [Number(next.id)])).get(Number(next.id))
  const served = async (): Promise<SinceLeft['served']> => {
    if (mine.kind === 'media') return 'same'
    if (!was) return 'another'
    // Nothing in the recycle bin is published, so its place says it.
    if (node.trashed !== binned) return 'same'
    const state = stateSince(was, now.served)
    if (state) return state
    return asLeft && (await servedAlike(pages, was, now.served)) ? 'same' : 'another'
  }

  const paths = [ACCESS_PREFIX, MEDIA_ACCESS_PREFIX, PLACE_PREFIX].map(
    (prefix) => `${prefix}${key}`,
  )
  const items = (await new ChangeRepository(db).itemsSince(runId, paths)).filter(
    (item) => item.changeId !== runId,
  )
  const [places, ...rules] = paths.toReversed().map((path) => items.filter((i) => i.path === path))
  const place = places?.[0]
  const parent = node.parentId === ROOT_ID ? undefined : await pages.nodes.byId(node.parentId)
  return {
    version: asLeft ? undefined : await pages.changedBetween(Number(left), now.head),
    served: await served(),
    access: rules.every((said) => (said[0]?.before ?? 'null') === (said.at(-1)?.after ?? 'null')),
    place: standsAsLeft(binned, place && (JSON.parse(place.before ?? 'null') as PagePlace | null), {
      parentKey: parent ? normaliseUuid(parent.key) : null,
      trashed: node.trashed,
    }),
    placeSaid: place !== undefined,
  }
}

/** The same of a folder, which has no versions: what the first change to take it since kept of it says how it was left. */
async function folderSinceLeft(
  db: Db,
  runId: string,
  key: string,
  binned: boolean,
): Promise<(SinceLeft & { placeSaid: boolean }) | undefined> {
  const nodes = new NodeRepository(db)
  const node = await nodes.byKey(key)
  if (!node) return undefined
  const since = (name: boolean, place: boolean) => ({
    version: name ? undefined : { name: true, text: false },
    served: 'same' as const,
    access: true,
    place,
    placeSaid: true,
  })
  if (binned || node.trashed) return since(true, node.trashed === binned)
  const kept = (await new ChangeRepository(db).itemsSince(runId, [`pages/${key}`])).find(
    (item) => item.changeId !== runId && item.before,
  )
  if (!kept?.before) return undefined
  const was = JSON.parse(kept.before) as {
    parentKey: string | null
    variants: Array<{ name: string }>
  }
  const parent = node.parentId === ROOT_ID ? undefined : await nodes.byId(node.parentId)
  return since(
    was.variants[0]?.name === node.text,
    (was.parentKey && normaliseUuid(was.parentKey)) === (parent ? normaliseUuid(parent.key) : null),
  )
}

/**
 * Whether an item is where a run left it: in the recycle bin where the run `binned` it. `first` is
 * what the first change since to say where it was says of that. One that says it was in the bin,
 * where the run left it out, has it binned between them: what it was binned from is where it was.
 * Pure.
 */
export function standsAsLeft(
  binned: boolean,
  first: PagePlace | null | undefined,
  now: Pick<PagePlace, 'parentKey'> & { trashed: boolean },
): boolean {
  if (first === undefined) return !binned && !now.trashed
  if (first === null || now.trashed !== binned || (binned && first.trashed !== true)) return false
  return now.parentKey === (first.trashed && !binned ? first.binnedFrom : first.parentKey)
}

/** Whether each language serves what it did: the same version, or one that says the same. */
async function servedAlike(
  pages: DocumentRepository,
  was: readonly ServedLanguage[],
  now: readonly ServedLanguage[],
): Promise<boolean> {
  const live = (served: readonly ServedLanguage[]) => served.filter((one) => one.eventId !== null)
  if (live(was).length !== live(now).length) return false
  for (const { languageId, culture, eventId } of live(was)) {
    const here = live(now).find((one) => one.languageId === languageId)?.eventId
    if (!here) return false
    if (here === eventId) continue
    const plan = await pages.rollbackPlan(String(eventId), { exact: true, against: here })
    if (
      !plan ||
      plan.shared ||
      (culture ? plan.cultures.includes(culture) : plan.cultures.length > 0)
    )
      return false
  }
  return true
}

/** The run of a family that stands in the way of one begun at some time in it, if any does. Pure. */
export function countsSince(
  family: readonly FamilyRun[],
  self: Pick<FamilyRun, 'startedAt'>,
): string | undefined {
  const here = (runs: readonly FamilyRun[]) => {
    const last = [...runs].sort(byTime).at(-1)
    return last !== undefined && last.depth % 2 === 0
  }
  const done = family.filter((run) => run.status === 'applied' || run.status === 'reverted')
  const then = here(done.filter((run) => run.startedAt.getTime() < self.startedAt.getTime()))
  if (then === here(done)) return undefined
  return done
    .filter((run) => run.status === 'applied')
    .sort(byTime)
    .at(-1)?.id
}

/**
 * Whether an item at version `head` is as a run left it, at `left`: that version, or one a revert
 * wrote in putting it back to that, or a publish that says all it did, as undoing in a workspace
 * makes. A save by hand is none of them.
 */
export async function isAsLeft(
  db: Db,
  nodeKey: string,
  head: number,
  left: number,
  pages?: DocumentRepository,
): Promise<boolean> {
  const all = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select(['c.run_id', 'c.event_id', 'c.before_event_id', 'r.reverts_run_id', 'r.change_kind'])
    .where('c.node_key', '=', normaliseUuid(nodeKey))
    .orderBy('c.id', 'desc')
    .execute()
  // One that left the version there was wrote none.
  const wrote = all.filter((row) => row.event_id !== null && row.event_id !== row.before_event_id)
  const seen = new Set<number>()
  for (let at: number | null = head; at !== null && !seen.has(at); ) {
    if (at === left) return true
    seen.add(at)
    const by = wrote.filter((row) => Number(row.event_id) === at)
    const revert = by.find((row) => row.reverts_run_id !== null)
    if (!revert) {
      if (!pages || !by.some((row) => row.change_kind === 'merge')) return false
      const plan = await pages.rollbackPlan(String(left), { exact: true, against: at })
      return plan !== undefined && !plan.shared && plan.cultures.length === 0
    }
    const undone = all.find((row) => row.run_id === revert.reverts_run_id) ?? revert
    at = undone.before_event_id === null ? null : Number(undone.before_event_id)
  }
  return false
}
