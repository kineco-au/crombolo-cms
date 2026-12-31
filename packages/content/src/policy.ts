/**
 * What a user may do to a document (story 170): the verbs each write needs, where
 * it needs them, the languages it touches and the properties it changes. One
 * table: the Management API's router builds its own early checks from it, and the
 * operations apply it to every user actor, whatever started the write.
 */
import {
  type AreaName,
  type BlockData,
  type BlockValue,
  blockShownIn,
  DocumentPermissions as D,
  ElementPermissions as E,
  fallbackPermissions,
  hasPathAccess,
  MediaPermissions as M,
  maySharedFields,
  permissionsForPath,
  propertyValuePermissions,
  ROOT_ACCESS,
  type StartNodes,
  sectionKey,
} from '@crombolo/core'
import type { ContentPrincipal } from './actor.ts'

/** The verbs each document write needs, on the page it names (and, where stated, a target). */
export const WRITE_VERBS = {
  create: [D.Create],
  save: [D.Update],
  publish: [D.Publish],
  unpublish: [D.Unpublish],
  trash: [D.Delete],
  delete: [D.Delete],
  move: [D.Move],
  /** Where a moved or copied page lands. */
  intoTarget: [D.Create],
  copy: [D.Duplicate],
  sort: [D.Sort],
  rollback: [D.Rollback],
  domains: [D.CultureAndHostnames],
  publicAccess: [D.PublicAccess],
  /** The recycle bin: restoring moves a page out of it. */
  restore: [D.Move],
  emptyBin: [D.Delete],
} as const satisfies Record<string, readonly string[]>

export type WriteKind = keyof typeof WRITE_VERBS

/**
 * The Library verbs each element and element folder write needs (story 361),
 * held in the groups' fallback permissions: group-wide, with no start nodes.
 */
export const ELEMENT_VERBS = {
  read: [E.Read],
  create: [E.Create],
  save: [E.Update],
  createAndPublish: [E.Create, E.Publish],
  saveAndPublish: [E.Update, E.Publish],
  publish: [E.Publish],
  unpublish: [E.Unpublish],
  trash: [E.Delete],
  delete: [E.Delete],
  move: [E.Move],
  copy: [E.Duplicate, E.Create],
  rollback: [E.Rollback],
  /** The recycle bin: restoring moves an element or folder out of it. */
  restore: [E.Move],
  /** Emptying the bin deletes the folders in it as well as the elements. */
  emptyBin: [E.Delete],
  createFolder: [E.Create],
  renameFolder: [E.Update],
  deleteFolder: [E.Delete],
  moveFolder: [E.Move],
  trashFolder: [E.Delete],
} as const satisfies Record<string, readonly string[]>

export type ElementWriteKind = keyof typeof ELEMENT_VERBS

/** Whether the user's groups hold every Library verb `kind` needs. Pure. */
export const mayInLibrary = (
  principal: Pick<ContentPrincipal, 'groups'>,
  kind: ElementWriteKind,
): boolean => {
  const granted = fallbackPermissions(principal.groups)
  return ELEMENT_VERBS[kind].every((verb) => granted.has(verb))
}

/**
 * Whether the user's Library folder holds `place` (an item's Library ancestors'
 * keys, then its own), or the top level or the recycle bin, which need the
 * whole Library (story 635). Pure.
 */
export function withinLibrary(
  principal: Pick<ContentPrincipal, 'startNodes'>,
  place: readonly string[] | 'root' | 'bin',
  trashed = false,
): boolean {
  const start = principal.startNodes.element ?? ROOT_ACCESS
  if (place === 'root' || place === 'bin') return start.root
  return hasPathAccess(start, place, trashed)
}

/** Whether the user holds a section, named in either vocabulary. Pure. */
export const holdsSection = (principal: ContentPrincipal, section: AreaName): boolean =>
  principal.allowedSections.some((alias) => sectionKey(alias) === sectionKey(section))

/**
 * Whether the user may act on a page at `chain` (its ancestors' keys, then its
 * own, root first), or on the root (`[]`) or the recycle bin. Pure.
 */
export function mayAt(
  principal: ContentPrincipal,
  verbs: readonly string[],
  place: readonly string[] | 'root' | 'bin',
  trashed = false,
): boolean {
  const start = principal.startNodes.document
  if (place === 'root' || place === 'bin') {
    if (!start.root) return false
    const granted = permissionsForPath(principal.groups, [])
    return verbs.every((verb) => granted.has(verb))
  }
  if (!hasPathAccess(start, place, trashed)) return false
  const granted = permissionsForPath(principal.groups, place)
  return verbs.every((verb) => granted.has(verb))
}

/**
 * Whether someone is given the whole of a tree, so that an item whose place can't be found is told
 * of as not there; to anyone else it is refused (stories 988, 1292). For pages, by a group that
 * holds the verbs and sets none on a page of its own. Pure.
 */
export const givenWhole = (
  start: StartNodes,
  { groups }: Pick<ContentPrincipal, 'groups'>,
  verbs?: readonly string[],
): boolean =>
  start.root &&
  (verbs === undefined ||
    verbs.every((verb) =>
      groups.some((group) => group.granular.size === 0 && group.defaults.includes(verb)),
    ))

/**
 * Whether the user may change media at `place` (an item's media ancestors' keys,
 * then its own), or at the top level or the recycle bin: the group-wide media
 * verb, within their media start nodes, as the Management API has always
 * checked. Pure.
 */
export function mayChangeMedia(
  principal: ContentPrincipal,
  place: readonly string[] | 'root' | 'bin',
  trashed = false,
): boolean {
  if (!fallbackPermissions(principal.groups).has(M.Update)) return false
  const start = principal.startNodes.media
  if (place === 'root' || place === 'bin') return start.root
  return place.length === 0 || hasPathAccess(start, place, trashed)
}

/** Whether the user may open an item of a tree at `place`, its ancestors' keys then its own. Pure. */
export function opensAt(
  principal: ContentPrincipal,
  tree: 'document' | 'media' | 'element',
  place: readonly string[],
  trashed = false,
): boolean {
  if (tree === 'document') return mayAt(principal, [D.Read], place, trashed)
  if (tree === 'element')
    return mayInLibrary(principal, 'read') && withinLibrary(principal, place, trashed)
  return (
    fallbackPermissions(principal.groups).has(M.Read) &&
    hasPathAccess(principal.startNodes.media, place, trashed)
  )
}

/** Whether the user may work in every culture named. Pure. */
export function mayUseCultures(principal: ContentPrincipal, cultures: readonly string[]): boolean {
  if (principal.hasAccessToAllLanguages) return true
  const allowed = new Set(principal.languages.map((l) => l.toLowerCase()))
  return cultures.every((c) => allowed.has(c.toLowerCase()))
}

/** Story 592: why a restore touching languages the user may not edit is refused. Pure. */
export function rollbackRefusal(
  barred: readonly string[],
  scope: { cultures?: readonly string[]; properties?: readonly unknown[] },
): string {
  const whole = !scope.cultures && !scope.properties
  return whole
    ? `You may not edit ${barred.join(', ')}, so this version cannot be restored whole. Restore your own languages alone.`
    : `You may not edit ${barred.join(', ')}.`
}

/** One property value as a save carries it. */
export interface PropertyValueRef {
  alias: string
  culture: string | null
  segment: string | null
  value: unknown
}

/** JSON with object keys in order, so equal values compare equal however they were built. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value ?? null, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  )

/** Each property's values by culture and segment, nulls left out: what a save would leave stored. */
function valuesByAlias(values: readonly PropertyValueRef[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>()
  for (const v of values) {
    if (v.value === null || v.value === undefined) continue
    const alias = v.alias.toLowerCase()
    const variants = out.get(alias) ?? new Map<string, string>()
    const where = `${v.culture?.toLowerCase() ?? ''}|${v.segment ?? ''}`
    if (!variants.has(where)) variants.set(where, canonical(v.value))
    out.set(alias, variants)
  }
  return out
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A shared value without what it holds for one language: the language's values in its
 * blocks, and where a block shows. The key 19's client gives each block's place is left
 * out too, so a value an older client saved is not changed by being opened. Pure.
 */
export function sharedPart(value: unknown): unknown {
  let held = value
  if (typeof value === 'string' && value.startsWith('{') && value.includes('"contentData"'))
    try {
      held = JSON.parse(value)
    } catch {
      return value
    }
  if (Array.isArray(held)) return held.map(sharedPart)
  if (!isObject(held)) return held
  const ofEvery = (list: unknown) =>
    Array.isArray(list) ? list.filter((entry) => !(isObject(entry) && entry.culture)) : list
  const blocks = Array.isArray(held.contentData)
  return Object.fromEntries(
    Object.entries(held).map(([name, inner]) => {
      if (blocks && name === 'expose') return [name, ofEvery(inner)]
      if (blocks && name === 'layout') return [name, withoutPlaceKeys(inner)]
      if (name === 'values') return [name, sharedPart(ofEvery(inner))]
      return [name, sharedPart(inner)]
    }),
  )
}

function withoutPlaceKeys(layout: unknown): unknown {
  if (Array.isArray(layout)) return layout.map(withoutPlaceKeys)
  if (!isObject(layout)) return layout
  return Object.fromEntries(
    Object.entries(layout)
      .filter(([name]) => !(name === 'key' && ('contentKey' in layout || 'items' in layout)))
      .map(([name, inner]) => [name, withoutPlaceKeys(inner)]),
  )
}

interface Said {
  variants: ReadonlyArray<{ culture: string | null; name: string }>
  values: readonly PropertyValueRef[]
}

/** What a save, or an item, says of one language, as text to compare. */
function saidOf(of: Said, culture: string, before: Said): string {
  const here = (each: { culture: string | null }) =>
    each.culture?.toLowerCase() === culture.toLowerCase()
  const values = of.values.filter(
    (each) => here(each) && each.value !== null && each.value !== undefined && each.value !== '',
  )
  return canonical([
    (of.variants.find(here) ?? before.variants.find(here))?.name ?? '',
    values
      .map((each) => [each.alias, each.segment ?? '', canonical(each.value)])
      .sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)),
  ])
}

/**
 * A save without what it says of a language its user may not edit and leaves as it was: a
 * whole item is sent to change one language. Pure.
 */
export function withoutUntouched<V extends Said['variants'][number], P extends PropertyValueRef>(
  principal: ContentPrincipal,
  input: { variants: V[]; values: P[] },
  before: Said,
): { variants: V[]; values: P[] } {
  const same = untouched(principal, input, before)
  const stays = (each: { culture: string | null }) => !same.has((each.culture ?? '').toLowerCase())
  return { variants: input.variants.filter(stays), values: input.values.filter(stays) }
}

/** The languages, in lower case, a save names that its user may not edit and leaves as they were. Pure. */
export function untouched(principal: ContentPrincipal, input: Said, before: Said): Set<string> {
  const same = new Set<string>()
  for (const { culture } of [...input.variants, ...input.values]) {
    if (!culture || mayUseCultures(principal, [culture])) continue
    if (saidOf(input, culture, before) === saidOf(before, culture, before))
      same.add(culture.toLowerCase())
  }
  return same
}

/** Every block a value holds, at any depth, with the blocks it is among. */
function* blocksIn(value: unknown): Generator<{ among: BlockValue; block: BlockData }> {
  let held = value
  if (typeof value === 'string' && value.startsWith('{') && value.includes('"contentData"'))
    try {
      held = JSON.parse(value)
    } catch {
      return
    }
  if (typeof held !== 'object' || held === null) return
  if (!Array.isArray(held)) {
    const { contentData, settingsData } = held as Json
    for (const block of [contentData, settingsData].flat())
      if (isObject(block) && block.key)
        yield { among: held as BlockValue, block: block as unknown as BlockData }
  }
  for (const inner of Object.values(held)) yield* blocksIn(inner)
}

/**
 * Whether a save changes what a block every language shares holds for one its user may not
 * edit: its words there, or whether it shows there. Pure.
 */
export function deniedBlockLanguage(
  principal: ContentPrincipal,
  before: Said,
  after: readonly PropertyValueRef[],
): boolean {
  if (principal.hasAccessToAllLanguages) return false
  const barred = (culture: string | null | undefined): culture is string =>
    typeof culture === 'string' && !mayUseCultures(principal, [culture])
  const languages = before.variants.flatMap((v) => (barred(v.culture) ? [v.culture] : []))
  const held = (values: readonly PropertyValueRef[]) => {
    const blocks = new Map<string, { words: string[]; shows: string[] }>()
    for (const shared of values.filter((v) => !v.culture))
      for (const { among, block } of blocksIn(shared.value)) {
        const key = block.key.toLowerCase()
        const words = (Array.isArray(block.values) ? block.values : [])
          .filter((v) => barred(v.culture) && v.value !== null && v.value !== undefined)
          .map((v) => canonical([v.alias, v.culture?.toLowerCase(), v.segment ?? '', v.value]))
        blocks.set(key, {
          words: [...(blocks.get(key)?.words ?? []), ...words].sort(),
          shows: languages.filter((culture) => blockShownIn(among, block, culture)),
        })
      }
    return blocks
  }
  const old = held(before.values)
  return [...held(after)].some(([key, { words, shows }]) => {
    const was = old.get(key)
    return (
      canonical(words) !== canonical(was?.words ?? []) ||
      (was !== undefined && canonical(shows) !== canonical(was.shows))
    )
  })
}

/**
 * The alias of the first value every language shares that a save would change, when the
 * user may not change those (story 277). Nothing is shared on an item that does not vary
 * by language. Pure.
 */
export function deniedSharedWrite(
  principal: Pick<ContentPrincipal, 'groups'>,
  before: { variants: readonly { culture: string | null }[]; values: readonly PropertyValueRef[] },
  after: readonly PropertyValueRef[],
): string | undefined {
  if (maySharedFields(principal.groups)) return undefined
  if (!before.variants.some((variant) => variant.culture)) return undefined
  const shared = (values: readonly PropertyValueRef[]) =>
    new Map(
      values
        .filter((v) => !v.culture && v.value !== null && v.value !== undefined)
        .map((v) => [
          `${v.alias.toLowerCase()}|${v.segment ?? ''}`,
          { alias: v.alias, text: canonical(sharedPart(v.value)) },
        ]),
    )
  const old = shared(before.values)
  const next = shared(after)
  for (const [where, { alias, text }] of next) if (old.get(where)?.text !== text) return alias
  for (const [where, { alias }] of old) if (!next.has(where)) return alias
  return undefined
}

export const SHARED_REFUSAL =
  'You may not change what every language of this shares. Restore your own languages alone.'

/** Whether some group writes every property, so there is nothing to check per property. Pure. */
export const writesEveryProperty = (principal: ContentPrincipal): boolean =>
  principal.groups.some(
    (group) => !group.properties?.size && group.defaults.includes(D.PropertyValueWrite),
  )

/**
 * The properties a save would change that the user's groups may not write
 * (`Umb.Document.PropertyValue.Write`, per property type). A value sent back as it
 * was is not a change; one left out that was stored is. Pure.
 */
export function deniedPropertyWrites<P extends { alias: string; key: string }>(
  principal: Pick<ContentPrincipal, 'groups'>,
  properties: readonly P[],
  before: readonly PropertyValueRef[],
  after: readonly PropertyValueRef[],
): P[] {
  const old = valuesByAlias(before)
  const next = valuesByAlias(after)
  return properties.filter((property) => {
    const alias = property.alias.toLowerCase()
    const a = old.get(alias) ?? new Map<string, string>()
    const b = next.get(alias) ?? new Map<string, string>()
    const changed = a.size !== b.size || [...a].some(([where, value]) => b.get(where) !== value)
    return (
      changed && !propertyValuePermissions(principal.groups, property.key).has(D.PropertyValueWrite)
    )
  })
}

/** The first of `deniedPropertyWrites`, or undefined. Pure. */
export const deniedPropertyWrite = <P extends { alias: string; key: string }>(
  principal: Pick<ContentPrincipal, 'groups'>,
  properties: readonly P[],
  before: readonly PropertyValueRef[],
  after: readonly PropertyValueRef[],
): P | undefined => deniedPropertyWrites(principal, properties, before, after)[0]

/** Values with each environment's own kept apart from the shared one, to be compared. Pure. */
export const environmentsApart = <
  V extends { segment?: string | null; environment?: string | null },
>(
  values: readonly V[],
): V[] =>
  values.map((v) => (v.environment ? { ...v, segment: `${v.segment ?? ''}|${v.environment}` } : v))

/** Fields named to whoever may not change them. Pure. */
export const fieldsNamed = (fields: ReadonlyArray<{ alias: string; name: string }>): string =>
  new Intl.ListFormat('en-GB').format(fields.map(({ alias, name }) => `"${name}" (${alias})`))
