/**
 * Story 955: what an undo would show to more people than before the change it undoes: a page or
 * file in its place, under other rules than it was then. docs/changes.md, "Who may see what comes
 * back".
 */
import { type MediaPolicy, normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import {
  ACCESS_PREFIX,
  type ChangeItem,
  ChangeRepository,
  MEDIA_ACCESS_PREFIX,
  type PagePlace,
  PLACE_PREFIX,
} from './changes.ts'
import { type KeptMediaRule, mediaRuleOf } from './kept-limits.ts'
import { noWiderAccess } from './limits-back.ts'
import { MediaAccessRepository } from './media-access.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { type PageAccess, PublicAccessRepository } from './public-access.ts'
import { SETTINGS_MEDIA_ACCESS_FILE } from './site-files.ts'

/** Who may see a media item, as it says itself. */
export interface OwnMediaLimits {
  rule: KeptMediaRule | null
  readPolicy: MediaPolicy
  writePolicy: MediaPolicy
  creator: string | null
}

/** What else the undo does that decides who may see them. */
export interface PutBack {
  /** The rules it puts back on pages and media, by key. */
  rules?: ReadonlyMap<string, PageAccess | null>
  media?: ReadonlyMap<string, OwnMediaLimits>
  /** Where it moves them back to. */
  moved?: ReadonlyMap<string, string | null>
  /** Whether it puts the change's files back, the media access file among them. */
  files?: boolean
}

/** One that more people would see than did. */
export interface Opened {
  key: string
  /** The page or folder the rule that covered it stood on. */
  above: string
  /** It is not beneath that one any more, whose own rule may be as it was. */
  moved: boolean
}

/** What a media item says itself, in one order, so that two can be compared as text. */
export async function ownMediaLimits(db: Db, key: string): Promise<OwnMediaLimits | undefined> {
  const access = new MediaAccessRepository(db)
  const item = await access.itemAccess(key)
  if (!item) return undefined
  const entry = await access.byNodeKey(key)
  const rule = entry ? mediaRuleOf(entry) : null
  return {
    rule: rule && {
      ...rule,
      groups: [...rule.groups].sort((a, b) => (a.name < b.name ? -1 : 1)),
      members: [...rule.members].sort((a, b) => (a.key < b.key ? -1 : 1)),
      memberTypes: [...rule.memberTypes].sort(),
    },
    readPolicy: item.readPolicy,
    writePolicy: item.writePolicy,
    creator: item.creatorMemberKey,
  }
}

/** Sets what a media item says itself. */
export async function putOwnMediaLimits(
  db: Db,
  key: string,
  { rule, readPolicy, writePolicy, creator }: OwnMediaLimits,
): Promise<void> {
  const access = new MediaAccessRepository(db)
  if (rule) await access.save({ nodeKey: key, ...rule })
  else await access.remove(key)
  await access.setItemAccess(key, { readPolicy, writePolicy })
  await access.setCreator(key, creator)
}

interface Seen {
  policy: MediaPolicy
  rule: KeptMediaRule | null
}

const readersOf = (rule: KeptMediaRule | null) =>
  new Set([
    ...(rule?.groups ?? []).filter((g) => g.read).map((g) => `group:${g.name.toLowerCase()}`),
    ...(rule?.members ?? []).filter((m) => m.read).map((m) => `member:${m.key}`),
  ])

/** Whether more people may read a file than did. Pure. */
export function readByMore(now: Seen, was: Seen): boolean {
  const everybody = ({ policy, rule }: Seen) =>
    policy === 'public' || (policy === 'inherit' && (rule === null || rule.publicRead))
  if (everybody(was)) return false
  if (everybody(now)) return true
  if (now.policy === 'none' || now.policy === 'creator' || was.policy === 'members') return false
  if (now.policy === 'members' || was.policy === 'none' || was.policy === 'creator') return true
  const readers = readersOf(was.rule)
  return [...readersOf(now.rule)].some((name) => !readers.has(name))
}

type Lines = Map<string, Record<string, unknown>>

/** The media access file's lines, by their keys. Pure. */
const linesIn = (text: string | null): Lines =>
  new Map(
    (text ?? '').split('\n').flatMap((line) => {
      if (!line.trim()) return []
      const item = JSON.parse(line) as Record<string, unknown>
      return typeof item.key === 'string' ? [[item.key, item] as const] : []
    }),
  )

const ruleIn = (lines: Lines, key: string): KeptMediaRule | null =>
  (lines.get(`rule:${key}`) as unknown as KeptMediaRule | undefined) ?? null

const RULE_TAKEN = ['SetPublicAccess', 'RemovePublicAccess']

/** Which of these, going back to what they were before `changeId`, more people would see. */
export async function openedBy(
  db: Db,
  changeId: string,
  items: ReadonlyArray<{ key: string; kind: string }>,
  { rules = new Map(), media = new Map(), moved = new Map(), files = false }: PutBack = {},
): Promise<Opened[]> {
  const wanted = (kind: string) =>
    items.flatMap((item) => (item.kind === kind ? [normaliseUuid(item.key)] : []))
  const [pages, mediaItems] = [wanted('document'), wanted('media')]
  if (pages.length + mediaItems.length === 0) return []
  const changes = new ChangeRepository(db)
  const said = await changes.itemsSince(changeId, [
    PLACE_PREFIX,
    ...(pages.length > 0 ? [ACCESS_PREFIX] : []),
    ...(mediaItems.length > 0 ? [MEDIA_ACCESS_PREFIX, SETTINGS_MEDIA_ACCESS_FILE] : []),
  ])
  /** What each path was before the first of them that names it. */
  const first = new Map<string, string | null>()
  for (const { path, before } of said) if (!first.has(path)) first.set(path, before)
  const unsaid = pages.length > 0 ? await takenUnsaid(db, changeId) : new Set<string>()
  if (said.length === 0 && unsaid.size === 0) return []

  const nodes = new NodeRepository(db)
  const byKey = new Map<string, Promise<NodeRow | undefined>>()
  const byId = new Map<number, Promise<NodeRow | undefined>>()
  for (const some of inChunks(new Set([...pages, ...mediaItems])))
    for (const node of await nodes.byKeys(some)) {
      byKey.set(normaliseUuid(node.key), Promise.resolve(node))
      byId.set(node.id, Promise.resolve(node))
    }
  const nodeOf = (key: string) => {
    const found = byKey.get(key) ?? nodes.byKey(key)
    byKey.set(key, found)
    return found
  }
  const parentNow = async (key: string): Promise<string | null> => {
    const node = await nodeOf(key)
    if (!node || node.parentId <= 0) return null
    const found = byId.get(node.parentId) ?? nodes.byId(node.parentId)
    byId.set(node.parentId, found)
    const parent = await found
    return parent ? normaliseUuid(parent.key) : null
  }
  const parentThen = async (key: string): Promise<string | null> => {
    const place = JSON.parse(first.get(`${PLACE_PREFIX}${key}`) ?? 'null') as PagePlace | null
    if (!place) return parentNow(key)
    return place.parentKey && normaliseUuid(place.parentKey)
  }
  const parentAfter = async (key: string) =>
    moved.has(key) ? (moved.get(key) ?? null) : parentNow(key)

  /** The item itself and those above it, the nearest first. */
  const chain = async (key: string, above: (key: string) => Promise<string | null>) => {
    const out: string[] = []
    for (let at: string | null = key; at && !out.includes(at); at = await above(at)) out.push(at)
    return out
  }
  const nearest = async <T>(keys: readonly string[], own: (key: string) => Promise<T | null>) => {
    for (const key of keys) {
      const rule = await own(key)
      if (rule !== null) return { key, rule }
    }
    return undefined
  }
  /** A thing asked of each key once. */
  const once = <T>(read: (key: string) => Promise<T>) => {
    const known = new Map<string, Promise<T>>()
    return (key: string) => {
      const found = known.get(key) ?? read(key)
      known.set(key, found)
      return found
    }
  }
  const out: Opened[] = []
  const opens = (key: string, above: string, after: readonly string[]) =>
    out.push({ key, above, moved: !after.includes(above) })

  const access = new PublicAccessRepository(db)
  const ruleNow = once((key) => access.ruleOf(key))
  const pageThen = async (key: string): Promise<PageAccess | 'untold' | null> => {
    const text = first.get(`${ACCESS_PREFIX}${key}`)
    if (text !== undefined) return JSON.parse(text ?? 'null') as PageAccess | null
    return (await ruleNow(key)) ?? (unsaid.has(key) ? 'untold' : null)
  }
  const pageAfter = async (key: string) =>
    rules.has(key) ? (rules.get(key) ?? null) : ruleNow(key)
  for (const key of pages) {
    const was = await nearest(await chain(key, parentThen), pageThen)
    if (!was) continue
    const after = await chain(key, parentAfter)
    const now = (await nearest(after, pageAfter))?.rule ?? null
    if (was.rule === 'untold' ? now === null : !noWiderAccess(now, was.rule))
      opens(key, was.key, after)
  }

  if (mediaItems.length === 0) return out
  const isFile = (item: ChangeItem) => item.path === SETTINGS_MEDIA_ACCESS_FILE
  const own = files ? said.find((item) => item.changeId === changeId && isFile(item)) : undefined
  const [ownBefore, ownAfter] = [linesIn(own?.before ?? null), linesIn(own?.after ?? null)]
  // One person's edit open while the change was made says how the file stood before both.
  const across = await openAcross(db, changeId, said.filter(isFile))
  const taken = across.size > 0 ? await mediaTaken(db, changeId) : new Set<string>()
  const mediaNow = once((key) => ownMediaLimits(db, key))
  /** What the first of them that says so gives: an import by item, any other by the whole file. */
  const mediaSaid = once(async (key) => {
    const item = said.find(
      (each) =>
        (isFile(each) && !across.has(each.changeId)) ||
        each.path === `${MEDIA_ACCESS_PREFIX}${key}`,
    )
    if (!item) return undefined
    return isFile(item)
      ? { lines: linesIn(item.before) }
      : { own: JSON.parse(item.before ?? 'null') as OwnMediaLimits | null }
  })
  const inLines = async (lines: Lines, key: string): Promise<Seen> => {
    const now = await mediaNow(key)
    const policy = lines.get(`item:${key}`)?.read as MediaPolicy | undefined
    // What a member uploaded is not in the file.
    return {
      rule: ruleIn(lines, key),
      policy: policy ?? (now?.creator ? now.readPolicy : 'inherit'),
    }
  }
  const asNow = async (key: string): Promise<Seen> => {
    const now = await mediaNow(key)
    return { rule: now?.rule ?? null, policy: now?.readPolicy ?? 'inherit' }
  }
  const mediaThen = once(async (key): Promise<Seen> => {
    const then = await mediaSaid(key)
    if (then?.lines) return inLines(then.lines, key)
    return then?.own ? { rule: then.own.rule, policy: then.own.readPolicy } : asNow(key)
  })
  const mediaAfter = once(async (key): Promise<Seen> => {
    const back = media.get(key)
    if (back) return { rule: back.rule, policy: back.readPolicy }
    const apart = [`rule:${key}`, `item:${key}`].some(
      (line) => JSON.stringify(ownBefore.get(line)) !== JSON.stringify(ownAfter.get(line)),
    )
    return apart ? inLines(ownBefore, key) : asNow(key)
  })
  for (const key of mediaItems) {
    const above = await chain(key, parentThen)
    const then = await nearest(above, async (each) => (await mediaThen(each)).rule)
    const after = await chain(key, parentAfter)
    const now = await nearest(after, async (each) => (await mediaAfter(each)).rule)
    const was = { policy: (await mediaThen(key)).policy, rule: then?.rule ?? null }
    const untold = then ? undefined : above.find((each) => taken.has(each))
    if (untold && now === undefined) opens(key, untold, after)
    else if (readByMore({ policy: (await mediaAfter(key)).policy, rule: now?.rule ?? null }, was))
      opens(
        key,
        was.policy === 'inherit' || was.policy === 'groups' ? (then?.key ?? key) : key,
        after,
      )
  }
  return out
}

/** When a change ended. */
async function endOf(db: Db, changeId: string): Promise<string | undefined> {
  const run = await db.q
    .selectFrom('content_transfer_run')
    .select(['started_at', 'finished_at'])
    .where('id', '=', changeId)
    .executeTakeFirst()
  const at = DbDate.fromDb(run?.finished_at ?? run?.started_at)
  return at ? (DbDate.toDb(at) as string) : undefined
}

/** Of the changes that hold these items, those begun before a change ended. */
async function openAcross(
  db: Db,
  changeId: string,
  items: readonly ChangeItem[],
): Promise<Set<string>> {
  const ids = new Set(items.flatMap((item) => (item.changeId === changeId ? [] : [item.changeId])))
  const from = await endOf(db, changeId)
  const out = new Set<string>()
  if (from)
    for (const some of inChunks(ids))
      for (const row of await db.q
        .selectFrom('content_transfer_run')
        .select('id')
        .where('id', 'in', some)
        .where('started_at', '<', from as never)
        .execute())
        out.add(String(row.id))
  return out
}

/** The media whose rule or own setting the audit log says was changed since a change ended. */
async function mediaTaken(db: Db, changeId: string): Promise<Set<string>> {
  const from = await endOf(db, changeId)
  if (!from) return new Set()
  const rows = await notInWorkspaces(db, from).where('entity_type', '=', 'MediaAccess').execute()
  return keysOf(rows)
}

const notInWorkspaces = (db: Db, from: string) =>
  db.q
    .selectFrom('audit_entry')
    .select('entity_key')
    .distinct()
    .where('occurred_at', '>=', from as never)
    .where((eb) =>
      eb.or([eb('detail', 'is', null), eb('detail', 'not like', 'In the workspace "%')]),
    )

const keysOf = (rows: ReadonlyArray<{ entity_key: string | null }>) =>
  new Set(rows.flatMap((row) => (row.entity_key ? [normaliseUuid(row.entity_key)] : [])))

/**
 * The pages whose rule the audit log says was set or taken off since a change ended. The site's own
 * code makes no change of it, so nothing else says there was one.
 */
async function takenUnsaid(db: Db, changeId: string): Promise<Set<string>> {
  const from = await endOf(db, changeId)
  if (!from) return new Set()
  return keysOf(await notInWorkspaces(db, from).where('action', 'in', RULE_TAKEN).execute())
}
