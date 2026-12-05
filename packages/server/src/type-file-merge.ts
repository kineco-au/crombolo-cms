/**
 * A type's file merged three ways as a type rather than by line (story 474): Shared's is
 * the base, and what the workspace has that Shared lacks is laid over it.
 */
import {
  parseContentType,
  type SchemaContentType,
  type SchemaGroup,
  type SchemaProperty,
  type SchemaTab,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
  writeContentType,
} from '@crombolo/schema'

export type TypeFileMerge =
  | { text: string }
  | { conflict: 'contradiction' }
  /** The two are different types under one alias: only updating from Shared can join them. */
  | { conflict: 'other-type' }

/** The kind of type a schema file holds, by its path in the schema folder. */
export function typeKindOfPath(path: string): SchemaTypeKind | undefined {
  for (const [kind, { dir }] of Object.entries(TYPE_KIND_FILES))
    if (path.startsWith(`${dir}/`) && path.endsWith('.toml')) return kind as SchemaTypeKind
  return undefined
}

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
 * Merges a type's file: Shared's (`theirs`) is the base, and the workspace's properties,
 * list entries and settings that Shared lacks or left as they were are laid over it. A
 * property or setting both changed differently, or a property removed on one side and
 * changed on the other, is a contradiction. Two types of different keys under one alias (made in two workspaces)
 * merge only when `otherType` allows, as updating from Shared does.
 */
export function mergeTypeFile(
  path: string,
  base: string | null,
  mine: string,
  theirs: string,
  options: { otherType: boolean },
): TypeFileMerge | undefined {
  const kind = typeKindOfPath(path)
  if (!kind) return undefined
  const read = (text: string) => parseContentType(path, text, kind).value
  const b = base === null ? undefined : read(base)
  const m = read(mine)
  const t = read(theirs)
  if (!m || !t || (base !== null && !b)) return undefined
  const merged = mergeTypeModels(b, m, t, options)
  return 'model' in merged ? { text: writeContentType(merged.model, kind) } : merged
}

/**
 * The model merge of `mergeTypeFile`, for a type in either form: `theirs` is Shared's,
 * `base` what the workspace started from, undefined where it made the type.
 */
export function mergeTypeModels(
  b: SchemaContentType | undefined,
  m: SchemaContentType,
  t: SchemaContentType,
  options: { otherType: boolean },
): { model: SchemaContentType } | Exclude<TypeFileMerge, { text: string }> {
  const otherType = !same(m.key, t.key)
  if (otherType && !options.otherType) return { conflict: 'other-type' }
  // Merging two different types: the workspace's is new to Shared's, with nothing in common.
  const was = otherType ? undefined : b

  const out = structuredClone(t)
  for (const field of SCALARS) {
    if (same(m[field], t[field])) continue
    // Two types joined have no common base: Shared's settings stand.
    if (!was) continue
    if (same(t[field], was[field])) (out as unknown as Record<string, unknown>)[field] = m[field]
    else if (!same(m[field], was[field])) return { conflict: 'contradiction' }
  }
  for (const field of LISTS) {
    const before = new Set(was?.[field] ?? [])
    const kept = t[field].filter((item) => !(before.has(item) && !m[field].includes(item)))
    for (const item of m[field]) if (!before.has(item) && !kept.includes(item)) kept.push(item)
    out[field] = kept
  }

  const ours = propertiesOf(m)
  const shared = propertiesOf(t)
  const earlier = was ? propertiesOf(was) : new Map<string, { p: SchemaProperty }>()
  for (const [alias, { p, at }] of ours) {
    const there = shared.get(alias)
    const then = earlier.get(alias)
    if (there) {
      if (same(definition(p), definition(there.p))) continue
      if (then && same(definition(then.p), definition(there.p))) {
        const list = listFor(out, there.at)
        const i = list.findIndex((q) => q.alias === alias)
        list[i] = { ...p, key: there.p.key }
        continue
      }
      if (then && same(definition(then.p), definition(p))) continue
      return { conflict: 'contradiction' }
    }
    if (then) {
      // Shared removed it: gone, unless the workspace changed it meanwhile.
      if (same(definition(then.p), definition(p))) continue
      return { conflict: 'contradiction' }
    }
    // The workspace's own: on another type its key is Shared's type's to derive.
    listFor(out, at).push(otherType ? { ...p, key: undefined } : p)
  }
  for (const [alias, { p }] of shared) {
    if (ours.has(alias)) continue
    const then = earlier.get(alias)
    if (!then) continue
    // The workspace removed it: gone, unless Shared changed it meanwhile.
    if (!same(definition(then.p), definition(p))) return { conflict: 'contradiction' }
    remove(out, alias)
  }
  return { model: out }
}
