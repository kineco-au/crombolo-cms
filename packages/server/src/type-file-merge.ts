/**
 * A type's file merged three ways as a type rather than by line (story 474): Main's is
 * the base, and what the workspace has that Main lacks is laid over it.
 */
import type { SchemaContentType, SchemaGroup, SchemaProperty, SchemaTab } from '@crombolo/schema'

export type TypeFileMerge =
  | { text: string }
  | { conflict: 'contradiction' }
  /** The two are different types under one alias: only updating from Main can join them. */
  | { conflict: 'other-type' }

const SCALARS = [
  'name',
  'description',
  'notes',
  'icon',
  'allowAtRoot',
  'isElement',
  'allowInLibrary',
  'variesByCulture',
  'variesBySegment',
  'collection',
  'folder',
  'since',
  'siteSearch',
  'siteSettings',
  'leaveOutWhereMissing',
  'formType',
  'cleanup',
  'seo',
] as const satisfies ReadonlyArray<keyof SchemaContentType>

const LISTS = ['compositions', 'allowChildren'] as const satisfies ReadonlyArray<
  keyof SchemaContentType
>

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const definition = ({ key: _key, ...rest }: SchemaProperty) => rest

/** Where a property sits: a tab, a group in it, or a group or the type itself. */
interface Place {
  tab?: SchemaTab
  group?: SchemaGroup
}

function propertiesOf(t: SchemaContentType): Map<string, { p: SchemaProperty; at: Place }> {
  const out = new Map<string, { p: SchemaProperty; at: Place }>()
  for (const p of t.properties) out.set(p.alias, { p, at: {} })
  for (const group of t.groups ?? [])
    for (const p of group.properties) out.set(p.alias, { p, at: { group } })
  for (const tab of t.tabs) {
    for (const p of tab.properties) out.set(p.alias, { p, at: { tab } })
    for (const group of tab.groups)
      for (const p of group.properties) out.set(p.alias, { p, at: { tab, group } })
  }
  return out
}

/** The list a property in `at` (of another copy of the type) belongs in, made where missing. */
function listFor(t: SchemaContentType, at: Place): SchemaProperty[] {
  const named = <T extends { name: string; alias?: string }>(
    items: T[],
    wanted: T,
    make: () => T,
  ) => {
    const found = items.find(
      (i) => (wanted.alias && i.alias === wanted.alias) || i.name === wanted.name,
    )
    if (found) return found
    const made = make()
    items.push(made)
    return made
  }
  if (!at.tab && !at.group) return t.properties
  if (!at.tab && at.group) {
    t.groups ??= []
    return named(t.groups, at.group, () => ({ ...(at.group as SchemaGroup), properties: [] }))
      .properties
  }
  const tab = named(t.tabs, at.tab as SchemaTab, () => ({
    ...(at.tab as SchemaTab),
    properties: [],
    groups: [],
  }))
  if (!at.group) return tab.properties
  return named(tab.groups, at.group, () => ({ ...(at.group as SchemaGroup), properties: [] }))
    .properties
}

function remove(t: SchemaContentType, alias: string): void {
  const drop = (list: SchemaProperty[]) => {
    const i = list.findIndex((p) => p.alias === alias)
    if (i >= 0) list.splice(i, 1)
  }
  drop(t.properties)
  for (const g of t.groups ?? []) drop(g.properties)
  for (const tab of t.tabs) {
    drop(tab.properties)
    for (const g of tab.groups) drop(g.properties)
  }
}

/**
 * Whose order a list has, of what all three hold: the side's that changed it, Main's where neither
 * or both alike did; undefined where each did otherwise (story 936).
 */
function orderOf(was: string[], mine: string[], theirs: string[]): string[] | undefined {
  const all = (list: string[]) =>
    list.filter((item) => [was, mine, theirs].every((side) => side.includes(item)))
  const [w, m, t] = [all(was), all(mine), all(theirs)]
  if (same(m, w) || same(m, t)) return theirs
  return same(t, w) ? mine : undefined
}

/** `items` with those `order` names in its order, the others where they are. */
function inOrderOf(items: string[], order: string[]): string[] {
  const named = order.filter((item) => items.includes(item))
  return items.map((item) => (order.includes(item) ? (named.shift() as string) : item))
}

/** A property both changed: each setting `theirs` left as it was, as `mine` has it. */
function settingsOver(was: SchemaProperty, mine: SchemaProperty, theirs: SchemaProperty) {
  const loose = (p: SchemaProperty) => ({ ...p }) as Record<string, unknown>
  const [w, m, t, out] = [loose(was), loose(mine), loose(theirs), loose(theirs)]
  for (const setting of new Set([...Object.keys(w), ...Object.keys(m)]))
    if (setting !== 'key' && same(t[setting], w[setting])) {
      if (m[setting] === undefined) delete out[setting]
      else out[setting] = m[setting]
    }
  return out as unknown as SchemaProperty
}

/**
 * A type's three sides merged as a model: `theirs` is Main's, the base; `base` what the
 * workspace started from, undefined where it made the type. What the workspace has that
 * Main lacks or left as it was is laid over it; a property or setting both changed
 * differently, or one removed on one side and changed on the other, is a contradiction.
 * Two types of different keys under one alias merge only when `otherType` allows, as
 * updating from Main does. With `prefer`, nothing contradicts: `theirs` stands, a property
 * both changed setting by setting.
 */
export function mergeTypeModels(
  b: SchemaContentType | undefined,
  m: SchemaContentType,
  t: SchemaContentType,
  options: { otherType: boolean; prefer?: 'theirs' },
): { model: SchemaContentType } | Exclude<TypeFileMerge, { text: string }> {
  const otherType = !same(m.key, t.key)
  if (otherType && !options.otherType) return { conflict: 'other-type' }
  // Merging two different types: the workspace's is new to Main's, with nothing in common.
  const was = otherType ? undefined : b

  const prefer = options.prefer === 'theirs'
  const out = structuredClone(t)
  for (const field of SCALARS) {
    if (same(m[field], t[field])) continue
    // Two types joined have no common base: Main's settings stand.
    if (!was) continue
    if (same(t[field], was[field])) (out as unknown as Record<string, unknown>)[field] = m[field]
    else if (!same(m[field], was[field]) && !prefer) return { conflict: 'contradiction' }
  }
  for (const field of LISTS) {
    const before = new Set(was?.[field] ?? [])
    const kept = t[field].filter((item) => !(before.has(item) && !m[field].includes(item)))
    for (const item of m[field]) if (!before.has(item) && !kept.includes(item)) kept.push(item)
    const order = was ? orderOf(was[field], m[field], t[field]) : t[field]
    if (!order && !prefer) return { conflict: 'contradiction' }
    out[field] = order ? inOrderOf(kept, order) : kept
  }

  const ours = propertiesOf(m)
  const shared = propertiesOf(out)
  const earlier = was ? propertiesOf(was) : new Map<string, { p: SchemaProperty }>()
  for (const [alias, { p, at }] of ours) {
    const there = shared.get(alias)
    const then = earlier.get(alias)
    // Another field of the name put in its place, with the key it has (story 928).
    const rekeyed = then !== undefined && !same(p.key, then.p.key)
    if (there) {
      if (rekeyed && !same(p.key, there.p.key)) {
        if (same(there.p.key, then.p.key)) there.p.key = p.key
        else if (!prefer) return { conflict: 'contradiction' }
      }
      if (same(definition(p), definition(there.p))) continue
      if (then && same(definition(then.p), definition(there.p))) {
        const list = listFor(out, there.at)
        const i = list.findIndex((q) => q.alias === alias)
        list[i] = { ...p, key: there.p.key }
        continue
      }
      if (then && same(definition(then.p), definition(p))) continue
      if (!prefer) return { conflict: 'contradiction' }
      if (then) {
        const list = listFor(out, there.at)
        list[list.findIndex((q) => q.alias === alias)] = settingsOver(then.p, p, there.p)
      }
      continue
    }
    if (then && !rekeyed) {
      // Main removed it: gone, unless the workspace changed it meanwhile.
      if (prefer || same(definition(then.p), definition(p))) continue
      return { conflict: 'contradiction' }
    }
    // The workspace's own: on another type its key is Main's type's to derive.
    listFor(out, at).push(otherType ? { ...p, key: undefined } : p)
  }
  for (const [alias, { p }] of shared) {
    if (ours.has(alias)) continue
    const then = earlier.get(alias)
    if (!then || !same(p.key, then.p.key)) continue
    // The workspace removed it: gone, unless Main changed it meanwhile.
    if (!same(definition(then.p), definition(p))) {
      if (prefer) continue
      return { conflict: 'contradiction' }
    }
    remove(out, alias)
  }
  return { model: out }
}
