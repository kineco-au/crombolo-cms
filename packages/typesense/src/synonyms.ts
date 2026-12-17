/**
 * A site's synonyms as Typesense takes them: it keeps a group to the one language it names, so
 * one for every language is given once for each. Pure.
 */
import { type SynonymDifference, type SynonymGroup, searchWords } from '@crombolo/core'
import { languageOf } from './documents.ts'

export interface SynonymItem {
  id: string
  synonyms: string[]
  locale?: string
}

export function synonymItems(
  groups: readonly SynonymGroup[],
  cultures: readonly string[],
): SynonymItem[] {
  return groups.flatMap((group) => {
    // Typed without its accents too, which only English ignores.
    const synonyms = [
      ...new Set(
        group.words.flatMap((word) => {
          const typed = word.normalize('NFC').toLowerCase()
          return [typed, searchWords(typed).join(' ')].filter(Boolean)
        }),
      ),
    ]
    const languages = new Set((group.culture ? [group.culture] : cultures).map(languageOf))
    return [...languages].map((locale) => ({ id: `${group.id}.${locale}`, synonyms, locale }))
  })
}

const groupOf = (item: SynonymItem) => item.id.slice(0, item.id.lastIndexOf('.'))
const said = ({ id, synonyms, locale }: SynonymItem) =>
  JSON.stringify([id, locale ?? '', [...synonyms].sort()])

export function synonymDifference(
  wanted: readonly SynonymItem[],
  held: readonly SynonymItem[],
): SynonymDifference {
  const has = new Set(held.map(said))
  const groups = new Set(wanted.map(groupOf))
  return {
    missing: [...new Set(wanted.filter((item) => !has.has(said(item))).map(groupOf))],
    extra: [...new Set(held.map(groupOf).filter((group) => !groups.has(group)))],
  }
}
