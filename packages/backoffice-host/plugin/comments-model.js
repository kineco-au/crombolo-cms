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

/**
 * Story 849: what heads a thread beside a workspace, where they are of many items: "Our story",
 * "Our story, Title (en-US)".
 */
export const itemPlaceOf = (thread) =>
  thread.property ? `${thread.item.name}, ${placeOf(thread)}` : thread.item.name

/** Story 675: whether the panel offers the field that starts the page's own thread. */
export const startsThread = (threads) => !threads.some((t) => t.property === null && !t.rejection)

/** Story 675: a count of comments in a list, and how many are new: "1 comment", "3 comments, 1 new". */
export const commentCount = (n, fresh = 0) =>
  `${n} ${n === 1 ? 'comment' : 'comments'}${fresh > 0 ? `, ${fresh} new` : ''}`

/** How a loss's id is kept as its item's key: whole, or cut, with a mark of the rest. */
const LONGEST_KEY = 255
const CUT_KEY = 200

/** Whether two items are one; `kind` may be left out, and a loss's key may be its whole id. */
export const sameItem = (kept, item) => {
  if (!kept || !item || (item.kind && kept.kind !== item.kind)) return false
  const key = String(item.key).toLowerCase()
  const own = String(kept.key).toLowerCase()
  return own === key || (key.length > LONGEST_KEY && own.startsWith(`${key.slice(0, CUT_KEY)}#`))
}

/**
 * Story 849: what is said of an item in a workspace's comments: how many, how many new, the
 * thread they open at, and whether it is rejected with none, to be asked about.
 *
 * @param {any} talk `GET comments/workspace`'s answer
 * @param {{ kind?: string, key: string }} item
 */
export function itemTalk(talk, item) {
  const threads = (talk?.threads ?? []).filter((t) => sameItem(t.item, item))
  const comments = threads.flatMap((t) => t.comments)
  const newest = (some) => some.findLast((t) => t.comments.some((c) => c.unread)) ?? some.at(-1)
  return {
    count: comments.length,
    fresh: comments.filter((c) => c.unread).length,
    thread: threads.find((t) => t.rejection && !t.resolved) ?? newest(threads),
    asks: talk?.mayReply === true && (talk.rejected ?? []).some((r) => sameItem(r, item)),
  }
}

/** What the mark on a field is called. */
export const markLabel = (name, count) =>
  count === 0
    ? `Comment on ${name}`
    : `${count} open ${count === 1 ? 'comment' : 'comments'} on ${name}`

/** What the Inbox says of a comment waiting. */
export const commentSays = ({ reason, text }) =>
  `${reason === 'mention' ? 'Mentioned you' : 'Replied'}: ${text}`
