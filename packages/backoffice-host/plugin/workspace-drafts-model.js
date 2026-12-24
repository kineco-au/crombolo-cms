/**
 * Story 784: what the top of an item's screen says of the workspaces that change it
 * (`workspace-drafts-line.js`): the person's own, and who else's, from `GET touched/{item}`.
 * Pure but for the one read each item opening makes, shared by everything that asks.
 */
import { workspacesApi } from './workspace-client.js'

export const DRAFT_WORDS = {
  open: 'Open it there',
  more: (n) => `${n} more`,
  who: 'Who',
  mine: 'You changed this in',
  theirs: (owner) => `${owner} changed this in`,
  hidden: (owner, ago) => `${owner} changed this in a workspace, ${ago}`,
  others: (n) => `${n} others changed this in workspaces`,
  row: (owner, workspace) => (workspace ? `${owner}, in ${workspace}` : owner),
}

/**
 * @typedef {{ workspace: { key: string, name: string }, owned: boolean, at: string }} Draft
 * @typedef {{ owner: string, workspace?: { key: string, name: string }, at: string }} Other
 */

/** The item kinds whose screens say it. */
export const DRAFT_ENTITY_TYPES = ['document', 'media', 'element']

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago, as a sentence says it: "3 hours ago", "yesterday", "last week". Pure. */
export function agoWords(at, now = Date.now()) {
  const since = Math.max(0, now - new Date(at).getTime())
  const count = (n, one, unit) => (n === 1 ? one : `${n} ${unit}s ago`)
  if (since < MINUTE) return 'just now'
  if (since < HOUR) return count(Math.floor(since / MINUTE), 'a minute ago', 'minute')
  if (since < DAY) return count(Math.floor(since / HOUR), 'an hour ago', 'hour')
  const days = Math.floor(since / DAY)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 30) return count(Math.floor(days / 7), 'last week', 'week')
  if (days < 365) return count(Math.floor(days / 30), 'last month', 'month')
  return count(Math.floor(days / 365), 'last year', 'year')
}

/** The same, starting a row: "Last week". Pure. */
export const agoTitle = (at, now) => {
  const words = agoWords(at, now)
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The lines an item's screen shows from the answer, leaving out the workspace the tab is in
 * (`here`, its key): `own`, the person's latest first with the rest, and `others`, one or
 * several. Undefined for a line with nothing to say. Pure.
 * @param {{ mine?: Draft[], items?: Other[] } | null | undefined} answer
 * @param {string | null} [here]
 * @returns {{ own?: { first: Draft, rest: Draft[] }, others?: Other[] }}
 */
export function draftLines(answer, here = null) {
  const away = (w) => !w || w.key !== here
  const mine = (answer?.mine ?? []).filter((d) => away(d.workspace))
  const others = (answer?.items ?? []).filter((d) => away(d.workspace))
  return {
    own: mine.length > 0 ? { first: mine[0], rest: mine.slice(1) } : undefined,
    others: others.length > 0 ? others : undefined,
  }
}

const READ_FOR_MS = 5000
const asked = new Map()
const answered = new Map()

/**
 * The answer for an item, read once however many parts of its screen ask as it opens; null
 * where it can't be read.
 */
export function draftsOf(item) {
  const held = asked.get(item)
  if (held && Date.now() - held.at < READ_FOR_MS) return held.answer
  const answer = workspacesApi
    .touched(item)
    .then((body) => {
      answered.set(item, body)
      return body
    })
    .catch(() => null)
  asked.set(item, { at: Date.now(), answer })
  return answer
}

/** The last answer read for an item, without asking again; undefined where none was. */
export const draftsKnown = (item) => answered.get(item)
