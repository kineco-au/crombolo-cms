/**
 * Story 985: what undoing an import does to words of the dictionary changed since. docs/content-transfer.md,
 * "Reverting".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Finding } from '@crombolo/data'
import { readUdt, type UdtItem, writeUdtAll } from './udt.ts'

/** What a finding of it is answered by: `--resolve dictionary=skip`. */
export const DICTIONARY_SUBJECT = 'dictionary'

interface Flat {
  key: string
  name: string
  parent: string | null
  translations: UdtItem['translations']
}

const flat = (items: readonly UdtItem[], parent: string | null = null): Flat[] =>
  items.flatMap(({ key: own, name, translations, children }) => {
    const key = normaliseUuid(own)
    return [{ key, name, parent, translations }, ...flat(children, key)]
  })

const asText = (item: Flat | undefined): string =>
  item
    ? JSON.stringify([
        item.name,
        item.parent,
        item.translations
          .filter((t) => t.translation !== '')
          .map((t) => [t.isoCode.toLowerCase(), t.translation])
          .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
      ])
    : ''

const nested = (items: readonly Flat[], parent: string | null = null): UdtItem[] =>
  items
    .filter((item) => item.parent === parent)
    .map(({ key, name, translations }) => ({
      key,
      name,
      translations,
      children: nested(items, key),
    }))

/** The items that are each in the next, from one of them or below them; none where the top is reached. */
function loopAbove(items: ReadonlyMap<string, Flat>, key: string): Set<string> | undefined {
  const seen: string[] = []
  for (let at: string | null | undefined = key; at; at = items.get(at)?.parent) {
    const from = seen.indexOf(at)
    if (from >= 0) return new Set(seen.slice(from))
    seen.push(at)
  }
  return undefined
}

export interface DictionaryUndo {
  /** The items an undo would lose words of, by name. */
  changed: string[]
  /** The dictionary the undo puts back with those as they are now. */
  keeping: string
}

/**
 * `now` is the dictionary here, `left` as the import or the last undo of it left it, undefined
 * where that was not kept, and `back` what the undo puts back. Pure.
 */
export function dictionaryUndo(
  now: string,
  left: string | undefined,
  back: string,
): DictionaryUndo {
  const read = (text: string) => flat(readUdt(text) ?? [])
  const [here, stood, found] = [read(now), left === undefined ? undefined : read(left), read(back)]
  const by = (items: readonly Flat[]) => new Map(items.map((item) => [item.key, item]))
  const [hereBy, stoodBy, foundBy] = [by(here), stood && by(stood), by(found)]
  const keys = new Set([...hereBy.keys(), ...(stoodBy?.keys() ?? []), ...foundBy.keys()])
  const changed = new Set(
    [...keys].filter((key) => {
      const is = asText(hereBy.get(key))
      return is !== asText(foundBy.get(key)) && (!stoodBy || is !== asText(stoodBy.get(key)))
    }),
  )
  const keeps = new Map<string, Flat>()
  for (const item of here) if (changed.has(item.key)) keeps.set(item.key, item)
  const names = new Map([...keeps.values()].map((item) => [item.name.toLowerCase(), item.key]))
  /** One whose name an item kept has since: what was in it goes in that. */
  const instead = new Map<string, string>()
  for (const item of found) {
    if (changed.has(item.key)) continue
    const taken = names.get(item.name.toLowerCase())
    if (taken) instead.set(item.key, taken)
    else keeps.set(item.key, item)
  }
  const missing = (key: string): Flat | undefined => hereBy.get(key) ?? foundBy.get(key)
  for (const item of [...keeps.values()]) {
    let parent = item.parent && (instead.get(item.parent) ?? item.parent)
    if (parent !== item.parent) keeps.set(item.key, { ...item, parent })
    while (parent && !keeps.has(parent)) {
      const above = missing(parent)
      if (!above) break
      keeps.set(parent, above)
      parent = above.parent
    }
  }
  // Story 1134: one kept is in what would go back into it. That stays where it is now.
  const nowIn = (key: string, loop: ReadonlySet<string>): string | null => {
    let above = hereBy.get(key)?.parent ?? null
    while (above && (loop.has(above) || !keeps.has(above)))
      above = hereBy.get(above)?.parent ?? null
    return above
  }
  const settled = new Set<string>()
  for (const key of keeps.keys())
    for (let loop = loopAbove(keeps, key); loop; loop = loopAbove(keeps, key)) {
      const left = [...loop].filter((each) => !settled.has(each))
      const goesBack = (each: string) => {
        const is = hereBy.get(each)
        return is !== undefined && !changed.has(each) && is.parent !== keeps.get(each)?.parent
      }
      const stays = left.find(goesBack) ?? left[0]
      const [first] = loop
      const at = (stays ?? first) as string
      const parent = stays ? nowIn(stays, loop) : null
      keeps.set(at, { ...(keeps.get(at) as Flat), parent })
      settled.add(at)
    }
  return {
    changed: [...changed].map(
      (key) => (hereBy.get(key) ?? stoodBy?.get(key) ?? foundBy.get(key))?.name ?? key,
    ),
    keeping: writeUdtAll(nested([...keeps.values()])),
  }
}

/** What is asked before words changed since are lost. Pure. */
export function dictionaryFinding(changed: readonly string[], told: boolean): Finding {
  const some = changed.slice(0, 10).map((name) => `"${name}"`)
  const rest = changed.length - some.length
  const names = [...some, ...(rest > 0 ? [`${rest} more`] : [])].join(', ')
  return {
    kind: 'person',
    code: 'dictionary-changed-since',
    subjectType: 'dictionary-item',
    subjectKey: DICTIONARY_SUBJECT,
    subjectName: DICTIONARY_SUBJECT,
    propertyAlias: null,
    culture: null,
    message: told
      ? `the dictionary was changed since, at ${names}: reverting loses that`
      : `the dictionary differs from what goes back, at ${names}. This run is of an earlier release and doesn't say what was changed since, which reverting loses`,
    link: null,
  }
}
