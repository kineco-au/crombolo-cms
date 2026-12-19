/**
 * Switching the tab's workspace in place (story 553), the one place it happens: for the
 * switch, the Workspaces pages, and back-office code's `chooseWorkspace`
 * (`workspace-contract.js`). The choice is checked as the switch would offer it, an editor
 * with unsaved changes asks first, then the choice is kept, everything that follows the
 * workspace is told, and the open section is opened again at the same address, unless it
 * follows the workspace itself (`meta.cromboloFollowsWorkspace`). No page reload.
 * docs/backoffice-hosting.md, "Switching in place".
 */
import { tellWorkspacesChanged } from './workspace-client.js'
import {
  CHOICE_WORDS,
  CHOOSE_WORKSPACE,
  CHOSEN_KEY,
  MAIN,
  OWN_KEY,
  readStored,
  shownWorkspace,
  WORKSPACE_CHOSEN,
  writeStored,
} from './workspace-contract.js'

const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()

/** The person's own workspace, kept where the site requires one. */
export const ownOf = (mine) => (mine?.required && mine.workspace?.key ? mine.workspace : null)

/**
 * What choosing `key` keeps in the tab, or why it may not be chosen: `'main'` is Main
 * (looked at only, where a workspace is required), null is no choice (the person's own
 * where one is required), and any other an open workspace the person is in, or one whose
 * request they decide (story 667). Pure.
 */
export function choiceFor(key, { mine, workspaces }) {
  if (key === null || key === undefined) return { kept: null }
  if (same(key, MAIN.key)) return { kept: mine?.required ? { ...MAIN } : null }
  const found = (workspaces ?? []).find((w) => same(w.key, key) && w.state === 'open')
  if (!found) return { refused: CHOICE_WORDS.unknown }
  // Story 667: one waiting on the person's decision is looked round, read only.
  if (!found.member && found.reviewing)
    return { kept: { key: found.key, name: found.name, reviewing: true } }
  if (!found.member) return { refused: CHOICE_WORDS.lookOnly }
  return { kept: { key: found.key, name: found.name } }
}

/**
 * The section a path below the back office is in, `section/…` or `live/section/…`: the
 * longest pathname that holds it, as the router matches them. Pure.
 */
export function sectionAt(path, sections) {
  const rest = /^(?:live\/)?section\/(.+)$/.exec(path ?? '')?.[1]
  if (!rest) return undefined
  let found
  for (const section of sections ?? []) {
    const name = section?.meta?.pathname
    if (!name || !(rest === name || rest.startsWith(`${name}/`))) continue
    if (!found || name.length > found.meta.pathname.length) found = section
  }
  return found
}

/** Whether a section follows the workspace itself, so switching leaves it open. */
export const followsWorkspace = (section) => section?.meta?.cromboloFollowsWorkspace === true

const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Whether the open editor may be left. Umbraco's own route-leave guard is asked, as a
 * navigation to `away` asks it: unchanged, nothing cancels and it may. With unsaved changes
 * the guard cancels and opens its leave-without-saving prompt: Stay answers no, Discard yes.
 * After Discard the guard navigates to `away` itself; that is held back, so the address
 * stays. `watchDiscard` answers `{ opened, answer, stop }` for the next prompt.
 */
export async function mayLeave({ target, away, watchDiscard, appearMs = 3000, settleMs = 1000 }) {
  const watching = await watchDiscard()
  try {
    const asked = new CustomEvent('willchangestate', {
      cancelable: true,
      detail: { url: away, eventName: 'pushstate' },
    })
    if (target.dispatchEvent(asked)) return true
    let pushed = () => {}
    const navigated = new Promise((resolve) => {
      pushed = resolve
    })
    const hold = (event) => {
      if (event.detail?.url !== away) return
      event.preventDefault()
      pushed()
    }
    target.addEventListener('willchangestate', hold)
    try {
      const opened = await Promise.race([
        watching.opened.then(() => true),
        later(appearMs).then(() => false),
      ])
      if (!opened) return false
      const left = await watching.answer
      if (left) await Promise.race([navigated, later(settleMs)])
      return left
    } finally {
      target.removeEventListener('willchangestate', hold)
    }
  } finally {
    watching.stop()
  }
}

/**
 * The switcher, given what it reads and does: `mine` and `list` ask the site, `side` and
 * `path` say where the tab is, `sections` every section's manifest, `mayLeave` asks an
 * editor with unsaved changes, `reopen` opens the section again.
 */
export function workspaceSwitcher({
  mine,
  list,
  side,
  path,
  sections,
  mayLeave: leave,
  reopen,
  storage = globalThis.sessionStorage,
  target = globalThis.window,
  told = tellWorkspacesChanged,
}) {
  let queue = Promise.resolve()

  const run = async (key, { force = false, reopen: reopening = true } = {}) => {
    if (side() === 'live') throw new Error(CHOICE_WORDS.live)
    const known = await mine()
    if (!known?.enabled) throw new Error(CHOICE_WORDS.off)
    const workspaces =
      key === null || key === undefined || same(key, MAIN.key) ? [] : ((await list())?.items ?? [])
    const choice = choiceFor(key, { mine: known, workspaces })
    if (choice.refused) throw new Error(choice.refused)
    const own = ownOf(known)
    writeStored(OWN_KEY, own, storage)
    const before = shownWorkspace(readStored(CHOSEN_KEY, storage), own)
    const after = shownWorkspace(choice.kept, own)
    if (same(before.key, after.key)) {
      writeStored(CHOSEN_KEY, choice.kept, storage)
      return after
    }
    const follows = followsWorkspace(sectionAt(path(), sections()))
    if (!force && !follows && !(await leave())) throw new Error(CHOICE_WORDS.stayed)
    writeStored(CHOSEN_KEY, choice.kept, storage)
    told()
    target?.dispatchEvent(new CustomEvent(WORKSPACE_CHOSEN, { detail: { ...after } }))
    if (reopening && !follows) reopen()
    return after
  }

  /** One switch at a time, each after the last. */
  const switchTo = (key, options) => {
    const next = queue.then(() => run(key, options))
    queue = next.catch(() => {})
    return next
  }

  const asked = (event) => {
    const { key, resolve, reject } = event.detail ?? {}
    if (typeof resolve !== 'function' || typeof reject !== 'function') return
    event.preventDefault()
    switchTo(key).then(resolve, reject)
  }

  return {
    switchTo,
    /** Takes back-office code's requests; answers how to stop. */
    listen() {
      target?.addEventListener(CHOOSE_WORKSPACE, asked)
      return () => target?.removeEventListener(CHOOSE_WORKSPACE, asked)
    },
  }
}

let installed

/** Makes the back office's switcher, once workspaces are known to be on (`workspaces.js`). */
export function installSwitcher(deps) {
  installed = workspaceSwitcher(deps)
  installed.listen()
  return installed
}

/**
 * Switches the tab to a workspace by key, `'main'`, or null for no choice. `force` skips
 * the unsaved-changes prompt, for a workspace that is gone; `reopen: false` leaves the
 * section open. Rejects in the switch's words.
 */
export const switchWorkspace = (key, options) =>
  installed ? installed.switchTo(key, options) : Promise.reject(new Error(CHOICE_WORDS.off))
