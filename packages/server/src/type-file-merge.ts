/**
 * A type's file merged three ways as a type rather than by line (story 474): Main's is
 * the base, and what the workspace has that Main lacks is laid over it.
 */
import type { SchemaContentType, SchemaProperty } from '@crombolo/schema'
import { changedBy, laidOut, layoutsOf, orderOf, type TypeLayout } from './type-layout.ts'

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

const placed = (t: SchemaContentType, layout: TypeLayout) =>
  new Map(
    [
      ...t.properties,
      ...(t.groups ?? []).flatMap((g) => g.properties),
      ...t.tabs.flatMap((tab) => [...tab.properties, ...tab.groups.flatMap((g) => g.properties)]),
    ].map((p) => [p.alias, { p, at: layout.placeOf.get(p.alias) as string }] as const),
  )

/** `items` with those `order` names in its order, the others where they are. */
function inOrderOf(items: string[], order: readonly string[]): string[] {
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

interface Placed {
  p: SchemaProperty
  at: string
}

/** Whether a field is as it was, and where it was. */
const unchanged = (then: Placed, now: Placed) =>
  then.at === now.at && same(definition(then.p), definition(now.p))

/** A field each side has, as merged; undefined where the two changed it differently. */
function fieldOf(
  then: SchemaProperty | undefined,
  mine: SchemaProperty,
  theirs: SchemaProperty,
  prefer: boolean,
): SchemaProperty | undefined {
  let there = theirs
  // Another field of the name put in its place, with the key it has (story 928).
  if (then && !same(mine.key, then.key) && !same(mine.key, theirs.key)) {
    if (same(theirs.key, then.key)) there = { ...theirs, key: mine.key }
    else if (!prefer) return undefined
  }
  if (same(definition(mine), definition(there))) return there
  if (then && same(definition(then), definition(there))) return { ...mine, key: there.key }
  if (then && same(definition(then), definition(mine))) return there
  if (!prefer) return undefined
  return then ? settingsOver(then, mine, there) : there
}

/**
 * A type's three sides merged as a model: `theirs` is Main's, the base; `base` what the
 * workspace started from, undefined where it made the type. What the workspace has that
 * Main lacks or left as it was is laid over it, its layout too (`type-layout.ts`); a property,
 * a setting or a place both changed differently, or a property removed on one side and
 * changed on the other, is a contradiction.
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
  // Two types joined have no common base: Main's settings stand.
  const stands = prefer || (!was && options.otherType)
  for (const field of SCALARS) {
    if (same(m[field], t[field])) continue
    if (!was) {
      if (stands) continue
      return { conflict: 'contradiction' }
    }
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

  const layouts = layoutsOf(was, m, t)
  const ours = placed(m, layouts.mine)
  const shared = placed(out, layouts.theirs)
  const earlier = was && layouts.was ? placed(was, layouts.was) : new Map<string, Placed>()
  const fields = new Map<string, Placed>()
  for (const [alias, there] of shared) {
    const mine = ours.get(alias)
    const then = earlier.get(alias)
    if (mine) {
      const p = fieldOf(then?.p, mine.p, there.p, prefer)
      const at = then
        ? (changedBy(then.at, mine.at, there.at)?.now ?? (prefer ? there.at : undefined))
        : stands || mine.at === there.at
          ? there.at
          : undefined
      if (!p || at === undefined) return { conflict: 'contradiction' }
      fields.set(alias, { p, at })
      continue
    }
    if (then && same(there.p.key, then.p.key)) {
      // The workspace removed it: gone, unless Main changed or moved it meanwhile.
      if (unchanged(then, there)) continue
      if (!prefer) return { conflict: 'contradiction' }
    }
    fields.set(alias, there)
  }
  for (const [alias, mine] of ours) {
    if (shared.has(alias)) continue
    const then = earlier.get(alias)
    if (then && same(mine.p.key, then.p.key)) {
      // Main removed it: gone, unless the workspace changed or moved it meanwhile.
      if (prefer || unchanged(then, mine)) continue
      return { conflict: 'contradiction' }
    }
    // The workspace's own: on another type its key is Main's type's to derive.
    fields.set(alias, otherType ? { ...mine, p: { ...mine.p, key: undefined } } : mine)
  }
  const layout = laidOut(layouts, fields, stands)
  if (!layout) return { conflict: 'contradiction' }
  const { groups: _, ...rest } = out
  return { model: { ...rest, ...layout } }
}
