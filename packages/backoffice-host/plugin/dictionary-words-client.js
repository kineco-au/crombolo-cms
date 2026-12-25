/**
 * The dictionary as a `{#key}` chip reads and changes it (story 297), at
 * <backoffice>/crombolo/api/dictionary/*. The session cookie carries the auth.
 * The list is fetched once and shared, and fetched again after a change.
 */

import { callerOf, settled } from './api.js'

/** Sent on `window` after a word is saved, so every chip shows the new words. */
export const WORDS_CHANGED = 'crombolo:dictionary-words-changed'

const ask = callerOf('dictionary', { otherwise: '' })

/** `{ ok, body }`, the body's `message` a refusal's words where it has any. */
const call = async (path, init) => {
  const { ok, status, message, body } = await settled(ask(path, init))
  return ok ? { ok, body } : { ok, status, body: { ...body, message } }
}

let listed

/** Every dictionary item, with its words in the default language. */
export const dictionaryWords = () => {
  listed ??= call('/words')
    .then((answer) => (answer.ok ? (answer.body.words ?? []) : []))
    .catch(() => [])
  return listed
}

/** One item: its words in each language, and whether this user may change them. */
export const dictionaryWord = (name) => call(`/words/${encodeURIComponent(name)}`)

/** Saves an item's words, by language; a language left empty has none. */
export const saveDictionaryWord = async (name, words) => {
  const answer = await call(`/words/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: { words },
  })
  if (answer.ok) {
    listed = undefined
    window.dispatchEvent(new CustomEvent(WORDS_CHANGED, { detail: { name } }))
  }
  return answer
}
