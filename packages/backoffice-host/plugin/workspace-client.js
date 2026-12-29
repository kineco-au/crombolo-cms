/**
 * Workspaces in the back office (story 384): which one this browser tab is in, kept
 * per tab and sent with every Management API call; each workspace's colour, from its
 * key; what the switch offers; and the calls the switch and its panels make.
 */

import {
  apiUrl,
  callerOf,
  headerFor,
  refusalForScreen,
  WORKSPACE_HEADER,
  workspaceHeaders,
} from './api.js'
import { unreachable } from './connection-guard-model.js'
import { forScreen, publishingForScreen } from './screen-words.js'
import { currentSide } from './sides.js'
import { CHOSEN_KEY, readStored, writeStored } from './workspace-contract.js'
import { goLiveAbout, goLiveTag } from './workspace-go-live-model.js'

export { callerOf, headerFor, WORKSPACE_HEADER, workspaceHeaders }

/** A fixed palette with enough contrast on white, so a colour is never chosen or stored. */
export const PALETTE = [
  '#1f6f8b',
  '#8a4f7d',
  '#2e7d32',
  '#b45309',
  '#6d28d9',
  '#b91c1c',
  '#0f766e',
  '#4d5a9b',
]

/** Each colour's name, for a person who can't see it, in the palette's order. */
export const PALETTE_NAMES = ['Blue', 'Plum', 'Green', 'Amber', 'Violet', 'Red', 'Teal', 'Indigo']

/** The colour a workspace is given while its owner hasn't chosen one: from its key. Pure. */
export function givenColour(key) {
  let hash = 0
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

/** The colours owners chose, by workspace key, as the list last said. */
const chosenColours = new Map()

/** Keeps the colours the workspaces' owners chose, so every place shows that one. */
export function rememberColours(workspaces) {
  for (const w of workspaces ?? []) {
    if (!w?.key) continue
    if (w.colour) chosenColours.set(String(w.key).toLowerCase(), w.colour)
    else chosenColours.delete(String(w.key).toLowerCase())
  }
}

/** A workspace's colour: the one its owner chose, or the one its key gives it. */
export function colourOf(key) {
  return chosenColours.get(String(key).toLowerCase()) ?? givenColour(key)
}

/**
 * Rows grouped by colour, in the palette's order, keeping their order within a colour;
 * each marked where a new colour starts. Pure but for the colours remembered.
 */
export function groupedByColour(rows) {
  const at = (row) => {
    const i = PALETTE.indexOf(colourOf(row.key))
    return i === -1 ? PALETTE.length : i
  }
  return rows
    .map((row, i) => ({ row, i, at: at(row) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ row, at: colour }, i, all) => ({
      ...row,
      startsColour: i > 0 && all[i - 1].at !== colour,
    }))
}

const DARK_INK = '#1f1d1a'
const LIGHT_INK = '#ffffff'

const luminance = (hex) => {
  const value = Number.parseInt(String(hex).replace('#', '').slice(0, 6), 16)
  const channel = (shift) => {
    const c = ((value >> shift) & 255) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

/** The contrast between two colours, 1 to 21 (WCAG). Pure. */
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The text colour that reads best on `background`: white or near-black. Pure. */
export const inkOn = (background) =>
  contrast(background, LIGHT_INK) >= contrast(background, DARK_INK) ? LIGHT_INK : DARK_INK

/** Story 790: "In release January launch". */
export const inRelease = (release) => `In release ${release.name}`

/** Why one is not published by itself. */
const heldWords = (workspace) =>
  workspace?.release ? inRelease(workspace.release) : 'You may not publish this workspace.'

/**
 * The grid of workspaces on Main's page: each one's status, as an icon and words, and
 * whether it may be merged from there. A conflicted one is settled in the workspace
 * itself, so it links there instead. Pure.
 */
export function mergeRows(workspaces) {
  return workspaces
    .filter((w) => w.state === 'open')
    .map((w) => {
      const status =
        w.conflicts > 0 && !w.approvedAt && !w.goLive
          ? {
              icon: 'icon-alert',
              tone: 'danger',
              label: `${w.conflicts} conflict${w.conflicts === 1 ? '' : 's'} with Main`,
            }
          : w.staged
            ? { icon: 'icon-download-alt', tone: 'warning', label: 'Staged from another site' }
            : w.goLive
              ? { icon: 'icon-time', tone: 'default', label: goLiveTag(w.goLive).says }
              : w.sent
                ? w.approvedAt
                  ? { icon: 'icon-check', tone: 'positive', label: 'Approved' }
                  : { icon: 'icon-time', tone: 'default', label: 'Waiting for approval' }
                : !w.member
                  ? { icon: 'icon-eye', tone: 'default', label: 'Yours to look at' }
                  : { icon: 'icon-check', tone: 'positive', label: 'Ready to publish' }
      const merge =
        w.conflicts > 0 && !w.approvedAt && !w.goLive
          ? { enabled: false, why: 'Settle its conflicts in the workspace first.' }
          : !w.mayPublish
            ? { enabled: false, why: heldWords(w) }
            : w.goLive && w.goLive.state !== 'not-published'
              ? { enabled: false, why: goLiveTag(w.goLive).says }
              : {
                  enabled: true,
                  why: `Publish ${w.name}`,
                }
      return {
        key: w.key,
        name: w.name,
        colour: colourOf(w.key),
        status,
        merge,
        // Read only as it is, so it is published from here with nothing to settle.
        ...(w.approvedAt || w.goLive ? { ready: true } : {}),
      }
    })
}

/** The workspace this tab is in, or null for Main. */
export const currentWorkspace = (storage = globalThis.sessionStorage) =>
  readStored(CHOSEN_KEY, storage) ?? null

/**
 * Keeps the tab's choice, or none with null. Switching goes through `switchWorkspace`
 * (`workspace-choosing.js`), which tells everything that follows it.
 */
export const chooseWorkspace = (workspace, storage = globalThis.sessionStorage) =>
  writeStored(CHOSEN_KEY, workspace, storage)

export const PURPOSE_HEADER = 'Crombolo-Purpose'

/**
 * Story 395: whether a screen is making content, rather than building the site's types
 * and templates, by the section it is in. Pure.
 */
export const purposeFor = (pathname) =>
  /\/section\/settings(\/|$)/.test(pathname ?? '') ? undefined : 'content'

/** A request, sent in the tab's workspace unless it names one; on the live side, in none. */
export const inWorkspace =
  (storage, side = currentSide) =>
  (request) => {
    if (side() === 'live') return request
    const path = new URL(request.url, globalThis.location?.href ?? 'http://localhost/').pathname
    const header = headerFor(currentWorkspace(storage))
    // Story 459: an extension's routes write through the site as the person, in this workspace.
    const toSite = path.includes('/management/api/') || path.includes('/crombolo/api/bundle/')
    if (header && toSite && !request.headers.has(WORKSPACE_HEADER))
      request.headers.set(WORKSPACE_HEADER, header)
    const purpose = purposeFor(globalThis.location?.pathname)
    if (purpose && path.includes('/management/api/') && !request.headers.has(PURPOSE_HEADER))
      request.headers.set(PURPOSE_HEADER, purpose)
    return request
  }

/**
 * A request sent once the server has said which workspace this tab works in (`asked`,
 * the answer to `mine`), so none goes out before it: a fresh load straight into an
 * editor would otherwise read Main's copy of the page. Where that call failed the request
 * still names the tab's workspace, so nothing meant for one is saved to Main.
 */
export const onceKnown = (asked, storage) => async (request) => {
  const mine = await asked
  return mine && !mine.enabled ? request : inWorkspace(storage)(request)
}

/** Whether the person may publish the workspace the tab is in, as its own answer says. Pure. */
const mayPublishHere = (current, workspaces) =>
  Boolean(current) &&
  (workspaces.find((w) => w.key === current.key)?.mayPublish ?? current.mayPublish) === true

/**
 * What the switch offers, in order. Publish only where the person may publish that
 * workspace and it has changes. Opening a new one and sharing are buttons beside the menu
 * (story 428), and every workspace is on the Workspaces page. Pure.
 */
export function menuFor({ current, workspaces, changes, state = 'open' }) {
  const items = []
  // Three sections, each divided from the one before: Main, the workspaces, what to do.
  items.push({
    action: 'main',
    section: 'main',
    label: 'Main',
    current: !current,
  })
  for (const w of workspaces)
    if (w.state === 'open' && w.member)
      items.push({
        action: 'enter',
        section: 'workspaces',
        workspace: w,
        label: w.name,
        current: current?.key === w.key,
      })
  if (current) {
    items.push({ action: 'changes', section: 'actions', label: `Changes (${changes})` })
    // Story 668: sent for approval where a workflow covers it, and its request once sent.
    const view = workspaces.find((w) => w.key === current.key)
    // Story 788: one with a time and no request has none to show.
    if (state !== 'open' && !(view?.goLive && !view.approvedAt))
      items.push({ action: 'request', section: 'actions', label: 'View request' })
    const decided = state !== 'open' && state !== 'sent-back'
    const send = !decided && view?.covered && view.member && changes > 0
    if (send) items.push({ action: 'send', section: 'actions', label: 'Send for approval' })
    else if (!decided && mayPublishHere(current, workspaces) && changes > 0)
      items.push({
        action: 'publish',
        section: 'actions',
        label: `Publish (${changes})`,
      })
    items.push({ action: 'address', section: 'actions', label: 'Open at its address' })
  }
  return items
}

/**
 * Story 428: which of the buttons beside the Content menu work where the tab is, and why
 * one does not. `current` is the workspace the tab is in, none in Main.
 */
export function controlsFor({ current, workspaces, changes = 0 }) {
  const view = current ? workspaces.find((w) => w.key === current.key) : undefined
  const inShared = 'Main is everyone’s: open a workspace first.'
  return {
    merge: !current
      ? { enabled: false, why: inShared }
      : !mayPublishHere(current, workspaces)
        ? { enabled: false, why: heldWords(view ?? current) }
        : changes === 0
          ? { enabled: false, why: 'It holds no changes to publish.' }
          : { enabled: true },
    share: !current
      ? { enabled: false, why: inShared }
      : view?.mine
        ? { enabled: true }
        : { enabled: false, why: 'Only its owner shares a workspace.' },
    remove: !current ? { enabled: false, why: inShared } : { enabled: true },
  }
}

/**
 * `read`, one at a time: asked again while it runs, it runs once more after, since what it read
 * may be from before whatever asked. Every caller waits for the read that answers it.
 */
export function rereading(read) {
  let running
  let again = false
  const run = async () => {
    do {
      again = false
      await read()
    } while (again)
  }
  return () => {
    if (running) {
      again = true
      return running
    }
    running = run().finally(() => {
      running = undefined
    })
    return running
  }
}

/**
 * Told on `window` when what the workspaces hold or are called may have changed: something
 * was saved through the Management API, or a workspace was opened, renamed or deleted.
 */
export const WORKSPACES_CHANGED = 'crombolo:workspaces-changed'

export const tellWorkspacesChanged = () =>
  globalThis.window?.dispatchEvent(new CustomEvent(WORKSPACES_CHANGED))

/** The workspace a tab is in: the one chosen, null for Main. Pure but for the tab's choice. */
export const tabWorkspace = (storage) => {
  const chosen = currentWorkspace(storage)
  return chosen?.key === 'main' ? null : chosen
}

/** What a tree's mark says of an item, by the mark the site gave it. */
export const MARK_WORDS = {
  changed: { tag: '', says: 'Changed' },
  new: { tag: 'New', says: 'New' },
  moved: { tag: 'Moved', says: 'Moved' },
  deleted: { tag: 'Deleted', says: 'Deleted' },
  below: { tag: '', says: 'Something below it is changed' },
}

/**
 * The mark an item carries, from what the workspace holds: by its key, or its path as a
 * tree names a file (`%2Fsite%dot%css` is `/site.css`). `below` for one that only holds a
 * marked item beneath it; nothing for one that is as Main has it. Pure.
 */
export function markOf(marks, unique) {
  if (!marks || unique === undefined || unique === null) return undefined
  let id = String(unique).replaceAll('%dot%', '.')
  try {
    id = decodeURIComponent(id)
  } catch {}
  const found = marks.items?.[id] ?? marks.items?.[id.toLowerCase()]
  if (found) return found
  return (marks.below ?? []).includes(id.toLowerCase()) ? 'below' : undefined
}

/** Story 677: how the Changes panel says what each item is. */
const UNDO_STATES = { changed: 'Changed', made: 'Made here', removed: 'Removed' }
const UNDO_WEIGHT = { changed: 0, made: 1, removed: 2 }

/** How a page's change is shown: removed, made here, or changed. Pure. */
const pageState = (kind) =>
  kind === 'made'
    ? 'made'
    : kind === 'trash' || kind === 'delete' || kind === 'gone'
      ? 'removed'
      : 'changed'

/**
 * One row for each item a workspace changed: its pages (`changes`) then its files (`files`),
 * a page listed twice (changed and moved) once, by what says most of it. Pure.
 *
 * @param {Array<{ key: string, name: string, kind: string, where?: string[], changedInMain?: boolean }>} pages
 * @param {Array<{ path: string, name?: string, where?: string, added?: boolean, removed?: boolean, changedInMain?: boolean }>} files
 */
export function undoRows(pages = [], files = []) {
  const byKey = new Map()
  // Story 679: Main changed it since, said once whichever of its listings says so.
  const inMain = new Set(pages.filter((p) => p.changedInMain).map((p) => p.key))
  for (const page of pages) {
    const state = pageState(page.kind)
    const had = byKey.get(page.key)
    if (had && UNDO_WEIGHT[had.state] >= UNDO_WEIGHT[state]) continue
    byKey.set(page.key, {
      name: page.name || page.key,
      where: (page.where ?? []).join(' › '),
      state,
      item: { page: page.key },
      changedInMain: inMain.has(page.key),
    })
  }
  return [
    ...byKey.values(),
    ...files.map((file) => ({
      name: file.name || file.path,
      where: file.where ?? '',
      state: file.added ? 'made' : file.removed ? 'removed' : 'changed',
      item: { path: file.path },
      changedInMain: file.changedInMain === true,
    })),
  ].map((row) => ({ ...row, stateLabel: UNDO_STATES[row.state] }))
}

/** Story 677: what "Undo change" is offered on, in its tree menu and its own Actions. */
export const UNDO_ENTITY_TYPES = [
  'document',
  'media',
  'element',
  'document-blueprint',
  'document-type',
  'media-type',
  'data-type',
  'template',
  'partial-view',
  'stylesheet',
  'script',
]

/** Story 679: the words of the mark and of the action. */
export const CHANGED_IN_MAIN = 'Changed in Main'
export const UPDATE_LABEL = 'Update from Main'

/**
 * Story 679: whether Main changed an item a tree or screen names by its `unique` since the
 * workspace's copy of it began, read as `undoOf` reads it. Pure.
 */
export function changedInMainOf(marks, unique) {
  if (!Array.isArray(marks?.main) || unique === undefined || unique === null) return false
  let id = String(unique).replaceAll('%dot%', '.')
  try {
    id = decodeURIComponent(id)
  } catch {}
  return marks.main.includes(id) || marks.main.includes(id.toLowerCase())
}

/**
 * Story 679: the "Changed in Main" line an item's screen shows, from what the tab's workspace
 * holds (`marksNow()`): the workspace, the item's target and whether the workspace is read
 * only; undefined where it shows none. Pure.
 */
export function changedInMainLine({ workspace, marks }, entityType, unique) {
  if (!workspace || !UNDO_ENTITY_TYPES.includes(entityType) || !changedInMainOf(marks, unique))
    return undefined
  const target = undoOf(marks, unique)
  return target ? { workspace, target, readOnly: marks?.readOnly === true } : undefined
}

/**
 * Story 679: what differs between two texts, word by word, as pieces to highlight: the
 * words both start and end with are the same, the rest is what changed. Pure.
 */
export function changedPieces(text, other) {
  const words = (t) => String(t ?? '').split(/(\s+)/)
  const a = words(text)
  const b = words(other)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++
  return [
    { text: a.slice(0, start).join(''), changed: false },
    { text: a.slice(start, a.length - end).join(''), changed: true },
    { text: a.slice(a.length - end).join(''), changed: false },
  ].filter((piece) => piece.text !== '')
}

/** Story 679: where the Changes and update views keep *Side by side* or *Combined*. */
export const VIEW_CHOICE_KEY = 'crombolo.changes.view'

/** Whether the views show Main's and mine side by side (the default) or combined. */
export const sideBySide = (storage = globalThis.localStorage) => {
  try {
    return storage?.getItem(VIEW_CHOICE_KEY) !== 'combined'
  } catch {
    return true
  }
}

/** Remembers the choice between visits. */
export const chooseSideBySide = (side, storage = globalThis.localStorage) => {
  try {
    storage?.setItem(VIEW_CHOICE_KEY, side ? 'side' : 'combined')
  } catch {}
}

/**
 * Story 679: the answers an update sends, by clash: `mine`, `theirs`, or for a file's block
 * edited by hand, `{ text }`. Every clash starts as mine. Pure.
 */
export function updateAnswers(clashes, chosen = {}, edited = {}) {
  const out = {}
  for (const clash of clashes ?? []) {
    const choice = chosen[clash.id] ?? 'mine'
    out[clash.id] = choice === 'edit' ? { text: edited[clash.id] ?? clash.mine } : choice
  }
  return out
}

/** The query naming a page or a file for `changes/diff`. Pure. */
export const itemQuery = (item) =>
  'page' in item ? `page=${encodeURIComponent(item.page)}` : `path=${encodeURIComponent(item.path)}`

/**
 * Story 677: what "Undo change" puts back for an item a tree or screen names by its
 * `unique`, read as `markOf` reads its mark; undefined for one with nothing to undo. Pure.
 */
export function undoOf(marks, unique) {
  if (!marks?.undo || unique === undefined || unique === null) return undefined
  let id = String(unique).replaceAll('%dot%', '.')
  try {
    id = decodeURIComponent(id)
  } catch {}
  return marks.undo[id] ?? marks.undo[id.toLowerCase()]
}

/** Story 678: "Copy to workspace…", pure. */
/** The workspaces a change may be copied into: open ones the person is in, but `from`. Pure. */
export const copyTargets = (workspaces, from) =>
  (workspaces ?? []).filter(
    (w) => w.key !== from && w.member && w.state === 'open' && !w.staged && !w.main,
  )

/** What the ask says: the question, and a line for each thing that comes or is replaced. Pure. */
export function copyAsk(move, name, said) {
  const verb = move ? 'Move' : 'Copy'
  const lines = [
    ...(said.comes ?? []).map((item) => `${item} comes too.`),
    ...(said.comesUnnamed > 0
      ? [
          said.comesUnnamed === 1
            ? '1 item you may not open comes too.'
            : `${said.comesUnnamed} items you may not open come too.`,
        ]
      : []),
    ...(said.replaces
      ? [`${said.to.name} already changed ${name}. Its change will be replaced.`]
      : []),
  ]
  return { headline: `${verb} ${name} to ${said.to.name}?`, lines, verb }
}

/** Who can see a workspace, as the back office words the two choices. */
/**
 * Who sees a workspace, in words: always its owner and the administrators, every editor
 * when it is open to them, and the groups and people it is shared with, by name. Pure.
 */
export function whoSees(view, groups = [], people = []) {
  const names = [...groups, ...people.filter((p) => !p.owner)].map((x) => x.name)
  const parts = ['Its owner', 'the administrators']
  if (view?.visibility === 'editors') parts.push('every editor')
  parts.push(...names)
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/**
 * What a merge did, as its summary shows it: the pages it touched grouped by how it left them
 * (live, taken down, kept as drafts by its undo, still down, sent for approval, deleted), then the media and files it
 * changed. `items` are the pages as the back office knows them now, by key: their name,
 * whether they are published, whether they are in the recycle bin; `forApproval` the
 * keys the merge sent for approval, known only in the tab that merged. Pure.
 */
export function mergeSections(change, items, forApproval = []) {
  const waiting = new Set(forApproval.map((k) => String(k).toLowerCase()))
  const sections = [
    { kind: 'published', title: 'Live', rows: [] },
    { kind: 'down', title: 'Taken down', rows: [] },
    { kind: 'draft', title: 'Kept as drafts', rows: [] },
    { kind: 'still', title: 'Still down', rows: [] },
    { kind: 'approval', title: 'Sent for approval', rows: [] },
    { kind: 'deleted', title: 'Deleted', rows: [] },
  ]
  const drafts = new Set((change.undone?.drafts ?? []).map((k) => String(k).toLowerCase()))
  const into = (kind, row) => sections.find((x) => x.kind === kind).rows.push(row)
  const media = []
  const seen = new Set()
  for (const page of change.pageChanges ?? []) {
    const key = String(page.key).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const item = items.get(key)
    const row = {
      key,
      name: item?.name ?? page.name ?? 'A page',
      made: page.action === 'create',
      ...(page.below ? { below: page.below } : {}),
      ...(item?.trashed || page.trashed ? { inBin: true } : {}),
      ...(page.kind && page.kind !== 'document' ? { of: page.kind } : {}),
    }
    if (page.action === 'recycle' || item?.trashed || page.trashed) into('deleted', row)
    else if (page.kind === 'media') media.push({ ...row, image: page.image === true })
    else if (waiting.has(key)) into('approval', row)
    else if (item?.published ?? page.live) into('published', row)
    else if (drafts.has(key)) into('draft', row)
    else into(page.wasLive ? 'down' : 'still', row)
  }
  const files = (change.files ?? []).map((f) => ({ path: f.path, kind: f.kind }))
  return [
    ...sections.filter((x) => x.rows.length > 0),
    ...(media.length + files.length > 0
      ? [{ kind: 'files', title: 'Also', rows: [...media, ...files] }]
      : []),
  ]
}

const BINS = {
  document: [
    'Crombolo.Section.Pages',
    'hasDocumentRootAccess',
    'section/content/workspace/document',
  ],
  media: ['Umb.Section.Media', 'hasMediaRootAccess', 'section/content/media/workspace/media'],
  element: [
    'Umb.Section.Library',
    'hasElementRootAccess',
    'section/content/library/workspace/element',
  ],
}

/** The recycle bin a deleted row of a summary is in; undefined where it is in none, or `user` may not open it. Pure. */
export function binLink(row, user) {
  const [section, root, path] = BINS[row.of ?? 'document'] ?? []
  const opens = row.inBin && user?.allowedSections?.includes(section) && user[root]
  return opens ? `${path}-recycle-bin-root` : undefined
}

/** Where a changed file is opened: a component in Code's editor, the rest at their place. Pure. */
export function fileLink(path) {
  const component = /^components\/(.+)$/.exec(path)
  if (component)
    return `section/content/code/workspace/partial-view/edit/${encodeURIComponent(
      `/${component[1].replaceAll('.', '%dot%')}`,
    )}`
  if (/^schema\//.test(path)) return 'section/content/structure'
  return 'section/content/code'
}

/** How far back the list's Merged section looks, in days: the choices, the first the default. */
export const MERGED_DAYS = [30, 60, 90, 180]

/** The merges among `changes` made within the last `days`, newest first. Pure. */
export function mergedWithin(changes, days, now = Date.now()) {
  const since = now - days * 24 * 60 * 60 * 1000
  return changes
    .filter((c) => c.kind === 'published-workspace' && new Date(c.startedAt).getTime() >= since)
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
}

/** The workspaces the list's filter shows: every one (`all`), or those the person is in. Pure. */
export const filtered = (workspaces, filter) =>
  filter === 'all' ? workspaces : workspaces.filter((w) => w.member)

/** The workspaces whose name holds `query`, whatever its case; all of them for none. Pure. */
export const named = (workspaces, query) => {
  const q = String(query ?? '')
    .trim()
    .toLowerCase()
  return q ? workspaces.filter((w) => String(w.name).toLowerCase().includes(q)) : workspaces
}

/** How many workspaces the list shows at once. */
export const WORKSPACES_PER_PAGE = 10

/**
 * One page of `items`, counted from 1 and kept within the pages there are, with what the
 * list says of it: `from`, `to` and `total` (11–20 of 34). Pure.
 */
export function pageOf(items, page, size = WORKSPACES_PER_PAGE) {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (at - 1) * size
  const shown = items.slice(start, start + size)
  return {
    items: shown,
    page: at,
    pages,
    total: items.length,
    from: items.length === 0 ? 0 : start + 1,
    to: start + shown.length,
  }
}

/**
 * The Workspaces page's list, in order: Main, then each open workspace the person can
 * see, the one the tab is in marked `here`. `note` says what stands out: conflicts, or
 * that it is someone else's to look at. Pure.
 */
export function workspaceRows({ current, workspaces }) {
  return [
    { key: 'main', name: 'Main', here: !current, note: '' },
    ...workspaces
      .filter((w) => w.state === 'open')
      .map((w) => ({
        key: w.key,
        name: w.name,
        here: current?.key === w.key,
        note: !w.member
          ? 'to look at'
          : w.conflicts > 0
            ? `${w.conflicts} conflict${w.conflicts === 1 ? '' : 's'}`
            : '',
        // Story 787: one sent says so, whose it is and how much it changes; story 788: one with a
        // time says it.
        ...(w.goLive
          ? { goLive: w.goLive, about: goLiveAbout(w.goLive, w.changes) }
          : w.sent
            ? {
                tag: w.approvedAt
                  ? { says: 'Approved', color: 'positive' }
                  : { says: 'Waiting for approval', color: 'default' },
                about: [
                  w.owner,
                  w.changes === undefined ? '' : `${w.changes} change${w.changes === 1 ? '' : 's'}`,
                ]
                  .filter(Boolean)
                  .join(' · '),
              }
            : {}),
      })),
  ]
}

/** The rows below Main, as the list draws them: filtered, found by name, grouped by colour. */
export const listedRows = ({ current, workspaces, filter, query }) =>
  groupedByColour(
    workspaceRows({ current, workspaces: named(filtered(workspaces, filter), query) }).slice(1),
  )

/**
 * The filter, search and page that show the workspace `key`, changing no more than they
 * must; undefined for Main, and for one the list does not hold.
 */
export function placeOf(key, { current, workspaces, filter, query }) {
  const workspace = workspaces.find((w) => w.key === key && w.state === 'open')
  if (!workspace) return undefined
  const shown = {
    filter: workspace.member ? filter : 'all',
    query: named([workspace], query).length > 0 ? query : '',
  }
  const at = listedRows({ current, workspaces, ...shown }).findIndex((row) => row.key === key)
  return { ...shown, page: Math.floor(at / WORKSPACES_PER_PAGE) + 1 }
}

/** Story 730: what each side of a link has that the other lacks. Pure. */
export const linkWords = (link) =>
  [
    link.toSend > 0 ? `${link.toSend} to send` : '',
    link.toBring > 0 ? `${link.toBring} to bring in` : '',
  ]
    .filter(Boolean)
    .join(', ') || 'Up to date'

/** Story 730: one side of a conflict with a workspace's copy on another site, as it reads. Pure. */
export const linkedValue = (conflict, value) =>
  conflict.field === '@deleted'
    ? value
      ? 'Deleted'
      : 'Not deleted'
    : conflict.field === '@published'
      ? value
        ? 'Published'
        : 'Not published'
      : value

/**
 * What the Workspaces page says of one, as cards: each a label, its words and a line below.
 * `members` are the people it is shared with, its owner among them; `link` is its copy on
 * another site, where it has one. Pure.
 */
export function workspaceFacts(
  view,
  members = [],
  changes = 0,
  when = (iso) => iso,
  groups = [],
  link = null,
) {
  const owner = members.find((m) => m.owner)
  const others = [
    ...groups.map((g) => g.name),
    ...members.filter((m) => !m.owner).map((m) => m.name),
  ]
  const conflicts =
    view.conflicts > 0
      ? `${view.conflicts} conflict${view.conflicts === 1 ? '' : 's'} with Main`
      : 'no conflicts'
  return [
    {
      label: 'Created by',
      value: owner?.name ?? 'Its owner',
      ...(owner ? { who: { key: owner.key, name: owner.name } } : {}),
      note: when(view.createdAt),
    },
    {
      label: 'Last changed',
      value: when(view.updatedAt),
      note:
        changes === 0
          ? 'No changes yet'
          : `${changes} change${changes === 1 ? '' : 's'}, ${conflicts}`,
    },
    {
      label: 'Shared with',
      value: others.length > 0 ? others.join(', ') : 'Nobody else',
      note: view.staged ? 'Holds a change from another site, to look at' : '',
    },
    ...(link
      ? [{ label: 'Linked to', value: `${link.name} on ${link.site.name}`, note: linkWords(link) }]
      : []),
  ]
}

/** Story 832: what a publish asks to be accepted, of its pages and of the site's types and files. Pure. */
export const toAccept = (plan) =>
  plan.toAccept ?? [
    ...(plan.findings ?? []),
    ...(plan.files?.items ?? []).filter((item) => item.accept),
  ]

/** What is sent for those ticked: each as it was shown, so that it is asked again once more goes with it. Pure. */
export const agreedOf = (plan, accepted) =>
  toAccept(plan).flatMap((f) => (accepted.has(f.id) ? [f.accept ?? f.id] : []))

/** Those ticked that a plan read again still asks for as they were. Pure. */
export const stillTicked = (was, plan) => {
  const agreed = new Set(was ? agreedOf(was.plan, was.accepted) : [])
  return new Set(toAccept(plan).flatMap((f) => (agreed.has(f.accept ?? f.id) ? [f.id] : [])))
}

const ask = callerOf('workspaces')
const changing = new Set()

const call = (path, init) => {
  const asked = ask(path, init)
  if (!init?.method || init.method === 'GET') return asked
  const done = asked.then(
    () => {},
    () => {},
  )
  changing.add(done)
  done.then(() => changing.delete(done))
  return asked
}

/**
 * Story 841: resolves once this tab's own changes to workspaces are answered and it has had time
 * to leave one it published or deleted.
 */
export async function workspaceCallsDone(settleMs = 2000) {
  if (changing.size === 0) return
  await Promise.all(changing)
  await new Promise((resolve) => setTimeout(resolve, settleMs))
}

export const workspacesApi = {
  mine: () => call('/mine'),
  /** Story 841: whether the tab may go on in a workspace, `{ state }`. */
  standing: (key) => call(`/standing?of=${encodeURIComponent(key)}`),
  /** Story 841: whether the workspace the browser's preview shows has gone, `{ state, key, name }`. */
  previewed: () => call('/standing?preview=true'),
  // Main is listed first for tools (story 447); the back office shows only workspaces.
  list: () =>
    call('').then((body) => {
      const items = (body.items ?? []).filter((w) => !w.main)
      rememberColours(items)
      return { ...body, items }
    }),
  /** Its colour, `#rrggbb`, or null for the one it is given. */
  colour: (key, colour) => call(`/${key}`, { method: 'PATCH', body: { colour } }),
  open: (name, more = {}) => call('', { method: 'POST', body: { name, ...more } }),
  describe: (key, description) => call(`/${key}`, { method: 'PATCH', body: { description } }),
  rename: (key, name) => call(`/${key}`, { method: 'PATCH', body: { name } }),
  privacy: (key, privacy) => call(`/${key}`, { method: 'PATCH', body: privacy }),
  discard: (key) => call(`/${key}`, { method: 'DELETE' }),
  changes: (key) => call(`/${key}/changes`),
  /** Story 734: the temporary records the person's own visits made in it. */
  records: (key) => call(`/${key}/records`),
  clearRecords: (key) => call(`/${key}/records`, { method: 'DELETE' }),
  marks: (key) => call(`/${key}/marks`),
  beneath: (key, page) => call(`/${key}/beneath/${page}`),
  diff: (key) => call(`/${key}/diff?against=main`),
  drop: (key, page) => call(`/${key}/changes/${page}`, { method: 'DELETE' }),
  /** Story 677: one page, `{ page }`, or file, `{ path }`, put back as Main has it. */
  undo: (key, item) => call(`/${key}/changes`, { method: 'DELETE', body: item }),
  files: (key) => call(`/${key}/files`),
  /** Story 723: its changed files by path alone, read without a merge plan. */
  listedFiles: (key) => call(`/${key}/files?listed=true`),
  /** Story 679: what one change differs from Main's by, and what both changed since. */
  changeDiff: (key, item) => call(`/${key}/changes/diff?${itemQuery(item)}`),
  /** Story 679: "Update from Main" for one item, `{ page | path, answers? }`. */
  update: (key, body) => call(`/${key}/changes/update`, { method: 'POST', body }),
  /** Story 678: one item copied, or moved, into another workspace: `{ to, page | path, move, check, confirm }`. */
  copy: (key, body) => call(`/${key}/changes/copy`, { method: 'POST', body }),
  dropPending: (key, id) => call(`/${key}/pending/${id}`, { method: 'DELETE' }),
  plan: (key) => call(`/${key}/publish`),
  /** `against` names what it was shown with, so one changed since is asked again (story 971). */
  answer: (key, page, field, side, against) =>
    call(`/${key}/conflicts`, {
      method: 'POST',
      body: { page, answers: { [field]: side }, against: { [field]: against } },
    }),
  /** Story 730: its copy on another site, `{ link }`, null where it has none. */
  link: (key) => call(`/${key}/link`),
  /** Story 730: a conflict with its copy on another site settled, a page's field or a file. */
  answerLinked: (key, conflict, side) =>
    conflict.kind === 'file'
      ? call(`/${key}/files/resolve`, {
          method: 'POST',
          body: { path: conflict.key, side, linked: true, against: conflict.against },
        })
      : call(`/${key}/conflicts`, {
          method: 'POST',
          body: {
            page: conflict.key,
            answers: { [conflict.field]: side },
            linked: true,
            against: { [conflict.field]: conflict.against },
          },
        }),
  merge: (key, accept) => call(`/${key}/publish`, { method: 'POST', body: { accept } }),
  /** Story 788: given a time to go live at, an ISO one, or another; and the time taken off. */
  schedule: (key, at, accept = []) =>
    call(`/${key}/publish`, { method: 'POST', body: { at, accept } }),
  unschedule: (key) => call(`/${key}/unschedule`, { method: 'POST' }),
  view: (key) => call(`/${key}`),
  /** Story 703: whether Save and publish of a page in Main goes there in one step, `{ direct, page }`. */
  publishToMain: (page) => call(`/publish-to-main/${page}`),
  /**
   * Story 785: one publishing action from Main, its answer; a body it cannot read, refused.
   * Throws as `fetch` does where no answer came, a gateway's for a server it can't reach included.
   */
  publishing: async (action, body, headers = {}) => {
    const response = await fetch(apiUrl('publishing', `/${action}`), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    const said = await response.json().catch(() => undefined)
    if (response.ok && said?.outcome) return publishingForScreen(said)
    if (unreachable(response) || (response.ok && !said)) throw new TypeError(`${response.status}`)
    return {
      outcome: 'refused',
      reasons: [forScreen(String(said?.message ?? `The server answered ${response.status}.`))],
      keptIn: null,
      stage: 'check',
    }
  },
  /** Story 793: a page taken down set to go live with the tab's workspace, in these languages. */
  bringBack: (page, cultures) =>
    workspacesApi.publishing(
      'bring-back',
      { page: String(page), ...(cultures ? { cultures } : {}) },
      workspaceHeaders(),
    ),
  /** Story 793: how a page stands in a workspace: live or not there and in Main, by language. */
  live: (key, page) => call(`/${key}/live/${page}`),
  /** Story 793: the pages that go live with it since the upgrade, until someone has seen them. */
  nowLive: (key) => call(`/${key}/now-live`),
  saidNowLive: (key) => call(`/${key}/now-live`, { method: 'POST' }),
  /**
   * Story 716: a page's bottom bar in Main, `{ covered, saveInMain, publish, offered, into }`, by
   * `{ page }` for a page Main holds or `{ parent, type, name }` for one being made.
   */
  saveChoices: (asked) => call(`/save-choices?${new URLSearchParams(asked)}`),
  /** Story 777: the same with `workspaces`, those *Save into workspace* offers and what each holds. */
  saveInto: (asked) =>
    call(`/save-choices?${new URLSearchParams({ ...asked, workspaces: 'true' })}`),
  /** Story 457: a staged workspace opened to work in, for good. */
  editable: (key) => call(`/${key}/editable`, { method: 'POST' }),
  /** Story 458: a staged workspace rejected, and what goes back as a change bundle to download. */
  sendBack: async (key) => {
    const response = await fetch(apiUrl('workspaces', `/${key}/send-back`), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/gzip, application/json' },
    })
    if (!response.ok) {
      const body = refusalForScreen(await response.json().catch(() => ({})))
      throw Object.assign(new Error(body.message ?? `The server answered ${response.status}.`), {
        body,
        status: response.status,
      })
    }
    const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')
    return { blob: await response.blob(), filename: named?.[1] ?? 'sent-back.tgz' }
  },
  members: (key) => call(`/${key}/members`),
  share: (key, userKey) => call(`/${key}/members`, { method: 'POST', body: { userKey } }),
  unshare: (key, userKey) => call(`/${key}/members/${userKey}`, { method: 'DELETE' }),
  shareGroup: (key, groupKey) => call(`/${key}/groups`, { method: 'POST', body: { groupKey } }),
  unshareGroup: (key, groupKey) => call(`/${key}/groups/${groupKey}`, { method: 'DELETE' }),
  /** Who a workspace may be shared with: the users and the user groups. */
  shareOptions: () => call('/share-options'),
  address: (key, path = '/') => call(`/${key}/open`, { method: 'POST', body: { path } }),
  touched: (page) => call(`/touched/${page}`),
  /** Story 668: sent for approval, `{ note, at, skip, hold }`; with `check`, only asked. */
  send: (key, body) => call(`/${key}/send`, { method: 'POST', body }),
  withdraw: (key) => call(`/${key}/withdraw`, { method: 'POST' }),
  /** Story 787: an approved one opened to change, its approvals taken away. */
  reopen: (key) => call(`/${key}/reopen`, { method: 'POST' }),
  /** Story 672: an administrator merges it without approval, saying why. */
  publishWithoutApproval: (key, reason, accept = []) =>
    call(`/${key}/without-approval`, { method: 'POST', body: { reason, accept } }),
  /** Story 842: the same, only asked. */
  askWithoutApproval: (key) =>
    call(`/${key}/without-approval`, { method: 'POST', body: { reason: '-', rehearse: true } }),
  /** Story 842: the pages one thing to accept takes something from. */
  losing: (key) => (item, skip, take) =>
    call(`/${key}/losing?${new URLSearchParams({ item, skip, take })}`),
  /** The request it waits on, if any, and its earlier ones, newest first. */
  request: (key) => call(`/${key}/request`),
}

/**
 * Story 723: how many changes a workspace holds to merge, from `changes` (its pages, moves and
 * deletes) and `files` (`files?listed=true`: templates, actions and every other file). Pure.
 */
export const heldCount = (changes, files) =>
  (changes?.items ?? []).length + (files?.changes ?? []).length

/** Story 723: what a workspace holds to merge, read: its pages and its files. */
export async function heldIn(key) {
  const [changes, files] = await Promise.all([
    workspacesApi.changes(key).catch(() => ({ items: [] })),
    workspacesApi.listedFiles(key).catch(() => ({ changes: [] })),
  ])
  return heldCount(changes, files)
}
