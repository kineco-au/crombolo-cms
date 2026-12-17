/** What the Synonyms tab and Insights say and check of words that mean the same (story 596). Pure. */
import { languageName } from './site-searches-model.js'

/** A word as two are compared, as `synonymWord` does on the server. */
export const foldWord = (word) =>
  word
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')

const sameAs = (word) => {
  const folded = foldWord(word)
  return (other) => foldWord(other) === folded
}

/** The group a word is in, other than `id`. */
export const groupOf = (groups, word, id) =>
  groups.find((group) => group.id !== id && group.words.some(sameAs(word)))

/** `words` with what was typed added, or why it is not. */
export function withWord(words, typed, groups, id) {
  const word = typed.replace(/\s+/g, ' ').trim()
  if (!word) return { words }
  if (!foldWord(word)) return { words, problem: 'Type a word or a phrase.' }
  const other = groupOf(groups, word, id)
  if (other) {
    const beside = other.words.filter((held) => !sameAs(word)(held)).join(', ')
    return { words, problem: `“${word}” is already with ${beside}.` }
  }
  return { words: words.some(sameAs(word)) ? words : [...words, word] }
}

export const shown = (groups, text) => {
  const wanted = text.trim().toLowerCase()
  return groups.filter((group) => group.words.some((word) => word.toLowerCase().includes(wanted)))
}

export const cultureSays = (culture) => (culture ? languageName(culture) : 'All languages')

/** What an empty list says. */
export const noSynonyms = (groups) =>
  groups.length > 0 ? 'No synonyms match.' : 'No synonyms yet.'

/** What is said over the list, if anything. */
export const synonymsNotice = ({ locked, answering }) =>
  locked
    ? { icon: 'icon-lock', text: 'Content on this site is locked.' }
    : answering
      ? undefined
      : { icon: 'icon-alert', text: 'Search isn’t responding. Changes apply when it’s back.' }

/** The group the dialog opens with for a phrase searched for: the one it is in, or a new one. */
export function groupFor(phrase, culture, { items, languages }) {
  const held = groupOf(items, phrase)
  if (held) return held
  const language = languages.find((code) => code.toLowerCase() === (culture ?? '').toLowerCase())
  return { words: [phrase], culture: language ?? null }
}
