/**
 * Stories 784 and 1118: *In workspaces* on an item's screen (`in-workspaces.js`): each workspace and
 * change that changes it, from `GET touched/{item}`. Pure but for the one read each item opening
 * makes, shared by everything that asks.
 */
import { CHANGE_TAGS, moment } from './changes-list-model.js'
import { WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'

export const DRAFT_WORDS = {
  title: 'In workspaces',
  open: 'Open',
}

/** The item kinds whose screens say it. */
export const DRAFT_ENTITY_TYPES = ['document', 'media', 'element']

const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1)

/** *Edited · You*, or whose the workspace is. */
export const editedBy = ({ does = 'edited', you, owner }) =>
  [capital(does), you ? 'You' : owner].filter(Boolean).join(' · ')

function rowOf(one, { named, kind, you, at }) {
  const { does = 'edited', goLive, owner, stands } = one
  return {
    name: named?.name ?? `${owner}’s ${kind}`,
    about: named ? editedBy({ does, you, owner }) : capital(does),
    ...(CHANGE_TAGS[stands] ? { tag: CHANGE_TAGS[stands] } : {}),
    ...(goLive ? { time: { iso: goLive.at, says: moment(goLive.at, at) } } : {}),
    ...(named ? { opens: { [kind]: named.key } } : {}),
  }
}

/**
 * The rows of an answer, the person's own first, leaving out the workspace the tab is in. One they
 * may not open is named by whose it is and opens nothing.
 *
 * @param {{ mine?: any[], items?: any[], changes?: any[] } | null | undefined} answer
 * @param {{ here?: string | null, timeZone?: string, now?: number }} [at]
 * @returns {Array<{ name: string, about: string, tag?: { says: string, background: string, color: string }, time?: { iso: string, says: string }, opens?: { workspace?: string, change?: string } }>}
 */
export function inWorkspaceRows(answer, at = {}) {
  const { mine = [], items = [], changes = [] } = answer ?? {}
  const away = ({ workspace }) => !workspace || workspace.key !== at.here
  const ofWorkspace = (you) => (one) =>
    rowOf(one, { named: one.workspace, kind: 'workspace', you: you(one), at })
  const ofChange = (one) => rowOf(one, { named: one.change, kind: 'change', you: one.mine, at })
  return [
    ...mine.filter(away).map(ofWorkspace(({ owned }) => owned)),
    ...changes.filter((one) => one.mine).map(ofChange),
    ...items.filter(away).map(ofWorkspace(() => false)),
    ...changes.filter((one) => !one.mine).map(ofChange),
  ]
}

const READ_FOR_MS = 5000
const asked = new Map()
globalThis.window?.addEventListener(WORKSPACES_CHANGED, () => asked.clear())

/**
 * The answer for an item, read once however many parts of its screen ask as it opens; null
 * where it can't be read.
 */
export function draftsOf(item) {
  const held = asked.get(item)
  if (held && Date.now() - held.at < READ_FOR_MS) return held.answer
  const answer = workspacesApi.touched(item).catch(() => null)
  asked.set(item, { at: Date.now(), answer })
  return answer
}
