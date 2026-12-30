/**
 * What a scheduled workspace changes, held against a change to Main and against another
 * workspace's (story 789). Pure: a field both take differently, a page one deletes, moves or takes
 * down that the other changes. The same value from both is in nobody's way.
 * docs/workspaces.md, "In the way".
 */
import { normaliseUuid, sameValue } from '@crombolo/core'
import type { ContentKind, MainStamp } from '@crombolo/data'
import { type MergePlan, mergedField } from './workspace-merge.ts'

/** One of Main's items a workspace changes, and how. */
export interface Touch {
  kind: ContentKind
  key: string
  nodeId: number
  name: string
  /** By a merge's field: as the workspace began and as it has it. */
  fields: Map<string, { base: unknown; value: unknown }>
  going?: true
  /** The parent it moves to, by node. */
  moves?: number
  /** Made live or taken down, by language; `''` for a page in none. */
  live: Map<string, boolean>
}

/** A page's address a workspace makes: its name beneath a parent of Main's. */
export interface WantedName {
  key: string
  name: string
  parentId: number
}

export interface Touches {
  items: Map<number, Touch>
  names: WantedName[]
  /** Main's items that pages it makes are beneath. */
  beneath: Map<number, string>
}

const ROOT = -1

/** What a workspace changes of Main, from its plan; `dropped` are fields it settled to leave alone. */
export function touchesOf(plan: MergePlan, dropped: ReadonlySet<string> = new Set()): Touches {
  const items = new Map<number, Touch>()
  const names: WantedName[] = []
  const beneath = new Map<number, string>()
  const left = (key: string, field: string) => dropped.has(`${normaliseUuid(key)}|${field}`)
  const touch = (nodeId: number, key: string, kind: ContentKind, name: string): Touch => {
    const held = items.get(nodeId)
    if (held) return held
    const made: Touch = {
      kind,
      key: normaliseUuid(key),
      nodeId,
      name,
      fields: new Map(),
      live: new Map(),
    }
    items.set(nodeId, made)
    return made
  }
  for (const { page, name, publish, unpublish } of plan.pages) {
    const parentId = page.above?.[0] ?? ROOT
    const named = page.fields.filter((f) => f.field === '@name' || f.field.startsWith('@name:'))
    const renamed = named.filter((f) => page.made || !sameValue(f.mine, f.base))
    if (page.kind === 'document')
      for (const f of renamed)
        if (f.mine) names.push({ key: normaliseUuid(page.key), name: String(f.mine), parentId })
    if (page.made) {
      if (page.kind === 'document' && parentId > 0) beneath.set(parentId, name)
      continue
    }
    if (left(page.key, '@deleted')) continue
    const own = touch(page.twinNodeId ?? page.nodeId, page.key, page.kind, name)
    for (const f of page.fields)
      if (!sameValue(f.mine, f.base) && !left(page.key, f.field))
        own.fields.set(f.field, { base: f.base, value: f.mine })
    for (const culture of publish ? (publish.cultures ?? ['']) : []) own.live.set(culture, true)
    if (!left(page.key, '@published')) {
      for (const culture of unpublish ? (unpublish.cultures ?? ['']) : [])
        own.live.set(culture, false)
      if (page.cultures.length === 0 && page.published.base === true && !page.published.mine)
        own.live.set('', false)
      for (const c of page.cultures) if (c.base === true && !c.mine) own.live.set(c.iso, false)
    }
  }
  for (const { pending } of plan.pending) {
    if (pending.key === null || pending.kind === 'sort' || pending.kind === 'gone') continue
    const field = pending.kind === 'move' ? '@place' : '@deleted'
    if (left(pending.key, field)) continue
    const own = touch(pending.nodeId, pending.key, pending.objectKind ?? 'document', pending.name)
    if (pending.kind === 'trash' || pending.kind === 'delete') own.going = true
    if (pending.kind === 'move' && pending.targetParentId !== null) {
      own.moves = pending.targetParentId
      if (own.kind === 'document')
        names.push({ key: own.key, name: pending.name, parentId: pending.targetParentId })
    }
  }
  for (const [id, own] of items)
    if (own.fields.size === 0 && own.live.size === 0 && !own.going && own.moves === undefined)
      items.delete(id)
  return { items, names, beneath }
}

/** One item of Main's before and after a write, with what it served. */
export interface MainChange {
  before: MainStamp
  /** Undefined for one deleted for good. */
  after: MainStamp | undefined
  /** What it serves then and now; empty while it is not live. */
  served: { before: ReadonlyMap<string, unknown>; after: ReadonlyMap<string, unknown> }
  /** What a time just set on it will publish. */
  toServe?: ReadonlyMap<string, unknown>
}

const cultureOf = (field: string): string | null =>
  field.startsWith('@name:')
    ? field.slice(6)
    : field.startsWith('@')
      ? null
      : field.split('|')[1] || null

const parsedRule = (rule: string | null) => (rule === null ? null : JSON.parse(rule))

/** The fields a change to Main is in the way of a workspace by; none for a change in nobody's way. */
export function clashesWithMain(own: Touch, change: MainChange): string[] {
  const { before, after, served } = change
  if (!after || (after.trashed && !before.trashed)) return own.going ? [] : ['@deleted']
  const out = new Set<string>()
  if (after.parentId !== before.parentId && after.parentId !== own.moves) out.add('@place')
  const down = (culture: string) => own.live.get(culture) === false
  const changes = own.fields.size > 0 || [...own.live.values()].some(Boolean)
  const isos = Object.keys(after.cultures)
  if (before.live && !after.live && !own.going && changes && !down('')) out.add('@published')
  if (after.live)
    for (const iso of isos)
      if (before.cultures[iso]?.live && !after.cultures[iso]?.live && !own.going && !down(iso))
        if ([...own.fields.keys()].some((f) => (cultureOf(f) ?? iso) === iso)) out.add('@published')
  const differs = (now: ReadonlyMap<string, unknown>) => {
    for (const [field, { base, value }] of own.fields) {
      if (field === '@access' || field === '@template') continue
      const iso = cultureOf(field)
      if (iso !== null && isos.length > 0 && !after.cultures[iso]?.live && now === served.after)
        continue
      const was = before.live && served.before.has(field) ? served.before.get(field) : base
      const is = now.get(field) ?? null
      if (!sameValue(is, was) && !sameValue(is, value)) out.add(field)
    }
    if (own.going)
      for (const field of new Set([...served.before.keys(), ...now.keys()]))
        if (!sameValue(now.get(field), served.before.get(field))) out.add('@deleted')
  }
  if (after.live) differs(served.after)
  if (change.toServe) differs(change.toServe)
  const access = own.fields.get('@access')
  if (
    access &&
    before.access !== after.access &&
    !sameValue(parsedRule(after.access), access.value)
  )
    out.add('@access')
  if (before.schedule !== after.schedule && after.schedule?.includes('"Expire"'))
    if (changes && !own.going && !down('')) out.add('@published')
  return [...out]
}

/** A field two scheduled workspaces take differently: the one going first's, and the later's own. */
export interface ScheduledConflict {
  kind: ContentKind | 'file'
  key: string
  name: string
  field: string
  mine: unknown
  theirs: unknown
}

/**
 * What `later` would do to the items `first` changes before it, where the two differ. Published
 * `together`, blocks each changed in other languages are merged, so they are none (story 1027).
 */
export function clashesBetween(
  first: Touches,
  later: Touches,
  together = false,
): ScheduledConflict[] {
  const out: ScheduledConflict[] = []
  for (const [id, theirs] of first.items) {
    const mine = later.items.get(id)
    if (!mine) continue
    const said = (field: string, own: unknown, other: unknown) =>
      out.push({
        kind: mine.kind,
        key: mine.key,
        name: theirs.name,
        field,
        mine: own,
        theirs: other,
      })
    if (theirs.going || mine.going) {
      if (theirs.going !== mine.going) said('@deleted', mine.going === true, theirs.going === true)
      continue
    }
    for (const [field, { base, value }] of mine.fields) {
      const other = theirs.fields.get(field)
      if (!other || sameValue(other.value, value)) continue
      if (
        together &&
        !field.startsWith('@') &&
        mergedField(cultureOf(field), base, value, other.value) !== undefined
      )
        continue
      said(field, value, other.value)
    }
    if (mine.moves !== undefined && theirs.moves !== undefined && mine.moves !== theirs.moves)
      said('@place', mine.moves, theirs.moves)
    for (const [culture, live] of mine.live)
      if (theirs.live.has(culture) && theirs.live.get(culture) !== live) {
        said('@published', live, theirs.live.get(culture))
        break
      }
  }
  return out
}

/** The pages of `later`'s at an address `first` makes, by name. */
export function sameAddress(first: Touches, later: Touches): WantedName[] {
  const taken = new Map(first.names.map((n) => [`${n.parentId}|${n.name.toLowerCase()}`, n.key]))
  return later.names.filter((n) => {
    const key = taken.get(`${n.parentId}|${n.name.toLowerCase()}`)
    return key !== undefined && key !== n.key
  })
}

/** A value's fingerprint, by what an editor calls the same. */
export function valueHash(value: unknown): string {
  const text =
    value === null || value === undefined || value === ''
      ? ''
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value)
  return new Bun.CryptoHasher('sha256').update(text).digest('hex').slice(0, 32)
}
