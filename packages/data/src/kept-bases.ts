/**
 * What a page's unanswered conflicts are still compared with, once another is answered (story 907).
 * docs/data-model.md, "A conflict left unanswered".
 */
import { withoutBlockLanguage } from './block-languages.ts'

/** By field, as a merge names it; the property's id finds its value under a new alias. */
export type KeptBases = Record<string, { base: unknown; property?: number }>

export const keptBasesOf = (text: string | null | undefined): KeptBases =>
  text ? (JSON.parse(text) as KeptBases) : {}

/** Whether a field, as a merge names it, is one language's: its name or a value. */
export const fieldIn = (field: string, iso: string) =>
  (field.startsWith('@name:')
    ? field.slice('@name:'.length)
    : field.split('|')[1]
  )?.toLowerCase() === iso.toLowerCase()

/** The same field where its type or property began, or stopped, varying by language. */
const otherwise = (field: string, language: string): string => {
  if (field === '@name') return `@name:${language}`
  if (field.startsWith('@name:')) return fieldIn(field, language) ? '@name' : field
  const [alias = '', culture = '', ...rest] = field.split('|')
  if (culture && !fieldIn(field, language)) return field
  return [alias, culture ? '' : language, ...rest].join('|')
}

/** What was kept for the fields a page has now. */
export function keptFor(
  kept: KeptBases,
  fields: ReadonlySet<string>,
  aliases: ReadonlyMap<number, string>,
  defaultLanguage: string,
): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const [then, { base, property }] of Object.entries(kept)) {
    const alias = property === undefined ? undefined : aliases.get(property)
    const named = alias === undefined ? then : [alias, ...then.split('|').slice(1)].join('|')
    const field = [named, otherwise(named, defaultLanguage)].find((f) => fields.has(f))
    if (field && !out.has(field)) out.set(field, base)
  }
  return out
}

/** The same without one language; null when nothing is left. */
export function keptWithout(text: string, iso: string): string | null {
  const left = Object.entries(keptBasesOf(text)).flatMap(([field, kept]) =>
    fieldIn(field, iso) ? [] : [[field, { ...kept, base: withoutBlockLanguage(kept.base, iso) }]],
  )
  return left.length > 0 ? JSON.stringify(Object.fromEntries(left)) : null
}
