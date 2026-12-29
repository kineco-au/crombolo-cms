/** How a type is laid out, its tabs, groups and the order of its fields, merged three ways (story 998). */
import type { SchemaContentType, SchemaGroup, SchemaProperty, SchemaTab } from '@crombolo/schema'

type Kind = 'type' | 'tab' | 'group'

/** The type itself, a tab or a group. `id` is the same in each side for the one box. */
interface Box {
  id: string
  kind: Kind
  name: string
  alias?: string
  item?: SchemaTab | SchemaGroup
  within?: Box
  fields: string[]
  tabs: Box[]
  groups: Box[]
}

export interface TypeLayout {
  boxes: ReadonlyMap<string, Box>
  /** The box each field is in, by alias. */
  placeOf: ReadonlyMap<string, string>
}

const ROOT = 'type'
const aliasesOf = (list: readonly SchemaProperty[]) => list.map((p) => p.alias)
const aliasOf = ({ alias }: { alias?: string }) => (alias === undefined ? {} : { alias })

function rootOf(t: SchemaContentType): Box {
  const root: Box = {
    id: ROOT,
    kind: 'type',
    name: '',
    fields: aliasesOf(t.properties),
    tabs: [],
    groups: [],
  }
  const groupIn = (within: Box) => (item: SchemaGroup) => ({
    id: '',
    kind: 'group' as const,
    name: item.name,
    ...aliasOf(item),
    item,
    within,
    fields: aliasesOf(item.properties),
    tabs: [],
    groups: [],
  })
  root.groups = (t.groups ?? []).map(groupIn(root))
  root.tabs = t.tabs.map((item) => {
    const tab: Box = {
      id: '',
      kind: 'tab',
      name: item.name,
      ...aliasOf(item),
      item,
      within: root,
      fields: aliasesOf(item.properties),
      tabs: [],
      groups: [],
    }
    tab.groups = item.groups.map(groupIn(tab))
    return tab
  })
  return root
}

const insideOf = (box: Box): Box[] =>
  [...box.tabs, ...box.groups].flatMap((b) => [b, ...insideOf(b)])
const heldBy = (box: Box): string[] => [...box.fields, ...insideOf(box).flatMap((b) => b.fields)]

const KINDS = ['tab', 'group'] as const
const ofKind = (root: Box, kind: Kind) => insideOf(root).filter((b) => b.kind === kind)

/**
 * Gives `side`'s boxes the ids of those of `known` they are: by alias, then name, in the same place;
 * with `renamed`, then by the fields they hold, or as the one empty box there that is left.
 */
function match(side: Box, known: Box, renamed: boolean): void {
  const used = new Set(insideOf(side).map((b) => b.id))
  for (const kind of KINDS) {
    const left = new Set(ofKind(known, kind).filter((b) => !used.has(b.id)))
    const unknown = () => ofKind(side, kind).filter((b) => b.id === '')
    const beside = (box: Box) => [...left].filter((b) => b.within?.id === box.within?.id)
    const take = (box: Box, found: Box | undefined) => {
      if (!found) return
      box.id = found.id
      left.delete(found)
    }
    for (const box of unknown())
      if (box.alias !== undefined)
        take(
          box,
          beside(box).find((b) => b.alias === box.alias),
        )
    for (const box of unknown())
      take(
        box,
        beside(box).find((b) => b.name === box.name),
      )
    if (!renamed) continue
    const shared = unknown().flatMap((box) => {
      const held = new Set(heldBy(box))
      return [...left].map((b) => ({ box, b, n: heldBy(b).filter((f) => held.has(f)).length }))
    })
    for (const { box, b, n } of shared.sort((a, b) => b.n - a.n))
      if (n > 0 && box.id === '' && left.has(b)) take(box, b)
    for (const box of unknown()) {
      const there = beside(box)
      const alone = unknown().filter((b) => b.within?.id === box.within?.id).length === 1
      const empty = [box, ...there].every((b) => heldBy(b).length === 0)
      if (there.length === 1 && alone && empty) take(box, there[0])
    }
  }
}

/** Ids for the boxes no other side has, known by where they are. */
function nameNew(side: Box): void {
  const taken = new Set(insideOf(side).map((b) => b.id))
  for (const kind of KINDS)
    for (const box of ofKind(side, kind)) {
      if (box.id !== '') continue
      const at = `${box.within?.id}/${kind}:${box.name}`
      let id = at
      for (let n = 2; taken.has(id); n++) id = `${at}:${n}`
      taken.add(id)
      box.id = id
    }
}

const layoutFrom = (root: Box): TypeLayout => {
  const boxes = [root, ...insideOf(root)]
  return {
    boxes: new Map(boxes.map((b) => [b.id, b])),
    placeOf: new Map(boxes.flatMap((b) => b.fields.map((f) => [f, b.id] as const))),
  }
}

export interface ThreeLayouts {
  was: TypeLayout | undefined
  mine: TypeLayout
  theirs: TypeLayout
}

/** The layouts of a type's sides, with one id for what is the same tab or group in each. */
export function layoutsOf(
  was: SchemaContentType | undefined,
  mine: SchemaContentType,
  theirs: SchemaContentType,
): ThreeLayouts {
  const [w, m, t] = [was && rootOf(was), rootOf(mine), rootOf(theirs)]
  if (w) {
    nameNew(w)
    match(t, w, true)
    match(m, w, true)
  }
  nameNew(t)
  match(m, t, false)
  nameNew(m)
  return { was: w && layoutFrom(w), mine: layoutFrom(m), theirs: layoutFrom(t) }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Whether only one side changed it, or both alike: then what it is now; undefined where they differ. */
export function changedBy<T>(was: T, mine: T, theirs: T): { now: T } | undefined {
  if (same(mine, theirs) || same(mine, was)) return { now: theirs }
  return same(theirs, was) ? { now: mine } : undefined
}

/**
 * Whose order a list has, of what all three hold: the side's that changed it, Main's where neither
 * or both alike did; undefined where each did otherwise (story 936).
 */
export function orderOf(
  was: readonly string[],
  mine: readonly string[],
  theirs: readonly string[],
): readonly string[] | undefined {
  const all = (list: readonly string[]) =>
    list.filter((item) => [was, mine, theirs].every((side) => side.includes(item)))
  const [w, m, t] = [all(was), all(mine), all(theirs)]
  if (same(m, w) || same(m, t)) return theirs
  return same(t, w) ? mine : undefined
}

/** `items` in the order of the side that changed it, what only one side has after what it follows there. */
function ordered(
  items: ReadonlySet<string>,
  was: readonly string[] | undefined,
  mine: readonly string[],
  theirs: readonly string[],
  stands: boolean,
): string[] | undefined {
  const frame = was ? (orderOf(was, mine, theirs) ?? (stands ? theirs : undefined)) : theirs
  if (!frame) return undefined
  const out = frame.filter((item) => items.has(item))
  const other = frame === mine ? theirs : mine
  for (const [i, item] of other.entries()) {
    if (!items.has(item) || out.includes(item)) continue
    const before = other.slice(0, i).findLast((earlier) => out.includes(earlier))
    let at = before === undefined ? 0 : out.indexOf(before) + 1
    // Where both added something in one place, Main's is first.
    if (other === mine) while (at < out.length && !mine.includes(out[at] as string)) at++
    out.splice(at, 0, item)
  }
  return out
}

/**
 * The merged type's fields laid out: `fields` by alias, each with the box it is in. Undefined where
 * the two sides changed the layout differently, unless Main's stands (`stands`).
 */
export function laidOut(
  { was, mine, theirs }: ThreeLayouts,
  fields: ReadonlyMap<string, { p: SchemaProperty; at: string }>,
  stands: boolean,
): Pick<SchemaContentType, 'properties' | 'groups' | 'tabs'> | undefined {
  const sides = (id: string) => [was, mine, theirs].map((side) => side?.boxes.get(id))
  const settled = <T>(id: string, of: (box: Box) => T): { now: T } | undefined => {
    const [w, m, t] = sides(id) as [Box | undefined, Box | undefined, Box | undefined]
    if (!m || !t) return { now: of((t ?? m ?? w) as Box) }
    if (!w) return { now: of(t) }
    return changedBy(of(w), of(m), of(t)) ?? (stands ? { now: of(t) } : undefined)
  }

  const there = new Map<string, Pick<Box, 'id' | 'kind' | 'name' | 'alias'> & { within?: string }>()
  const add = (id: string): boolean => {
    if (there.has(id)) return true
    const [name, alias, within] = [
      settled(id, (b) => b.name),
      settled(id, (b) => b.alias),
      settled(id, (b) => b.within?.id),
    ]
    if (!name || !alias || !within) return false
    const kind = (sides(id).find((b) => b) as Box).kind
    there.set(id, { id, kind, name: name.now, ...aliasOf({ alias: alias.now }) })
    if (within.now === undefined) return true
    Object.assign(there.get(id) as object, { within: within.now })
    return add(within.now)
  }
  for (const id of new Set([...theirs.boxes.keys(), ...mine.boxes.keys()])) {
    const [w, m, t] = sides(id)
    // Taken away on one side: gone, unless the other called it something else or it holds a field.
    const kept = m ?? t
    if (w && kept && !(m && t)) {
      if (same([kept.name, kept.alias], [w.name, w.alias])) continue
      if (!stands) return undefined
      if (!t) continue
    }
    if (!add(id)) return undefined
  }
  for (const { at } of fields.values()) if (!add(at)) return undefined

  const list = (id: string, of: (box: Box) => string[], items: Iterable<string>) => {
    const [w, m, t] = sides(id).map((box) => (box ? of(box) : undefined))
    return ordered(new Set(items), w, m ?? [], t ?? [], stands)
  }
  let clashes = false
  const inOrder = (id: string, of: (box: Box) => string[], items: Iterable<string>) => {
    const found = list(id, of, items)
    if (!found) clashes = true
    return found ?? []
  }
  const propertiesIn = (id: string) =>
    inOrder(
      id,
      (b) => b.fields,
      [...fields].flatMap(([alias, { at }]) => (at === id ? [alias] : [])),
    ).map((alias) => (fields.get(alias) as { p: SchemaProperty }).p)
  const boxesIn = (id: string, kind: 'tab' | 'group') =>
    inOrder(
      id,
      (b) => (kind === 'tab' ? b.tabs : b.groups).map((one) => one.id),
      [...there.values()].flatMap((b) => (b.kind === kind && b.within === id ? [b.id] : [])),
    )
  const said = (id: string) => {
    const [, m, t] = sides(id)
    const { alias: _, ...item } = ((t ?? m ?? sides(id)[0]) as Box).item as SchemaGroup
    const { name, alias } = there.get(id) as { name: string; alias?: string }
    return { ...item, name, ...aliasOf({ alias }) }
  }
  const groupsIn = (id: string): SchemaGroup[] =>
    boxesIn(id, 'group').map((group) => ({ ...said(group), properties: propertiesIn(group) }))
  const groups = groupsIn(ROOT)
  const out = {
    properties: propertiesIn(ROOT),
    ...(groups.length > 0 ? { groups } : {}),
    tabs: boxesIn(ROOT, 'tab').map((tab) => ({
      ...said(tab),
      properties: propertiesIn(tab),
      groups: groupsIn(tab),
    })),
  }
  return clashes ? undefined : out
}
