/** What the Comments panel and the marks on fields work out (story 583). Pure. */

/**
 * The mention being typed before the caret: where it starts and what it says so far, or
 * undefined when there is none.
 *
 * @param {string} text
 * @param {number} caret
 */
export function mentionAt(text, caret) {
  const found = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))
  return found ? { from: caret - found[1].length - 1, query: found[1] } : undefined
}

/** `text` with the mention being typed finished as `name`, and where the caret goes. */
export function withMention(text, caret, name) {
  const at = mentionAt(text, caret)
  if (!at) return { text, caret }
  const before = `${text.slice(0, at.from)}@${name} `
  return { text: before + text.slice(caret).replace(/^ /, ''), caret: before.length }
}

/** The people picked whose name is still in the text. */
export const stillMentioned = (text, people) => [
  ...new Map(people.filter((p) => text.includes(`@${p.name}`)).map((p) => [p.key, p])).values(),
]

/**
 * A comment's text in pieces, those naming someone it mentions marked.
 *
 * @param {string} text
 * @param {Array<{ name: string }>} mentions
 * @returns {Array<{ text: string, mention: boolean }>}
 */
export function partsOf(text, mentions) {
  const names = mentions
    .map((m) => `@${m.name}`)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (names.length === 0) return [{ text, mention: false }]
  return text
    .split(new RegExp(`(${names.join('|')})`))
    .map((part, i) => ({ text: part, mention: i % 2 === 1 }))
    .filter((part) => part.text !== '')
}

/** How many open threads a field has, in the language shown. */
export const openOn = (threads, alias, culture) =>
  threads.filter(
    (t) =>
      !t.resolved && t.property?.alias === alias && (t.culture === null || t.culture === culture),
  ).length

/** What a thread is about: "Title (en-US)", or the page. */
export const placeOf = (thread) =>
  thread.property
    ? `${thread.property.name}${thread.culture ? ` (${thread.culture})` : ''}`
    : 'The page'

/** The threads the panel lists: open or resolved, the newest said first. */
export const listed = (threads, resolved) =>
  threads
    .filter((t) => Boolean(t.resolved) === resolved)
    .sort((a, b) => b.comments.at(-1).at.localeCompare(a.comments.at(-1).at))

/** Story 675: whether the panel offers the field that starts the page's own thread. */
export const startsThread = (threads) => !threads.some((t) => t.property === null)

/** Story 675: a page's count of comments in a list: "1 comment", "3 comments". */
export const commentCount = (n) => `${n} ${n === 1 ? 'comment' : 'comments'}`

/** What the mark on a field is called. */
export const markLabel = (name, count) =>
  count === 0
    ? `Comment on ${name}`
    : `${count} open ${count === 1 ? 'comment' : 'comments'} on ${name}`

/** What the Inbox says of a comment waiting. */
export const commentSays = ({ reason, text }) =>
  `${reason === 'mention' ? 'Mentioned you' : 'Replied'}: ${text}`
