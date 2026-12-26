/** What the Comments panel and the marks on fields work out (story 583). Pure. */

/**
 * The mention being typed before the caret: where it starts and what it says so far, up to three
 * words of a name, or undefined when there is none.
 *
 * @param {string} text
 * @param {number} caret
 * @param {Array<{ handle?: string | null }>} [picked] those mentioned already, whose handle ends one
 */
export function mentionAt(text, caret, picked = []) {
  const found = /(?:^|[\s(])@([^\s@]*(?: [^\s@]+){0,2})$/.exec(text.slice(0, caret))
  if (!found) return undefined
  const [first, ...more] = found[1].split(' ')
  if (more.length > 0 && picked.some((p) => p.handle === first.toLowerCase())) return undefined
  return { from: caret - found[1].length - 1, query: found[1] }
}

/** `text` with the mention being typed finished as the person's handle, and where the caret goes. */
export function withMention(text, caret, person) {
  const at = mentionAt(text, caret)
  if (!at) return { text, caret }
  const before = `${text.slice(0, at.from)}@${person.handle ?? person.name} `
  return { text: before + text.slice(caret).replace(/^ /, ''), caret: before.length }
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** How a text names each person: by their handle, or in a comment from before by their name. */
const names = (people) =>
  people
    .flatMap((person) => [
      { person, says: `@${person.name}`, as: escaped(`@${person.name}`) },
      ...(person.handle
        ? [
            {
              person,
              says: `@${person.handle}`,
              as: `(?<![\\p{L}\\p{N}_.+/%&=#@-])@${person.handle}(?![\\p{L}\\p{N}_])`,
            },
          ]
        : []),
    ])
    .sort((a, b) => b.says.length - a.says.length)

/** The people picked who are still in the text. */
export const stillMentioned = (text, people) => [
  ...new Map(
    names(people)
      .filter(({ as }) => new RegExp(as, 'u').test(text))
      .map(({ person }) => [person.key, person]),
  ).values(),
]

/**
 * A comment's text in pieces, those naming someone it mentions with who it is.
 *
 * @template {{ name: string, handle?: string | null }} T
 * @param {string} text
 * @param {T[]} mentions
 * @returns {Array<{ text: string, person?: T }>}
 */
export function partsOf(text, mentions) {
  const known = names(mentions)
  if (known.length === 0) return [{ text }]
  return text
    .split(new RegExp(`(${known.map(({ as }) => as).join('|')})`, 'u'))
    .map((part, i) =>
      i % 2 === 1
        ? { text: part, person: known.find(({ says }) => says === part)?.person }
        : { text: part },
    )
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
