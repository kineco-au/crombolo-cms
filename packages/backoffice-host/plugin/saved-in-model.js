/**
 * Story 792: what "Saved in <workspace>" decides (`saved-in.js`), with nothing of the page
 * itself: its words, which publishing answers left the change in a workspace, where *Open*
 * leads, and holding back the toasts it takes the place of.
 */
import { openThereAddress, pageAddress } from './covered-save-model.js'

export const SAVED_IN_WORDS = {
  savedIn: (workspace) => `Saved in ${workspace}`,
  open: 'Open',
}

/**
 * The workspace a call made from Main left its change in, or undefined where it went live, was
 * saved in Main or left nothing. Publishing a workspace moves no change into one. Pure.
 */
export function keptBy(action, answer) {
  if (action === 'workspace' || !answer || answer.dryRun) return undefined
  const kept =
    answer.outcome === 'refused'
      ? answer.keptIn
      : answer.outcome !== 'done' || answer.route === 'workspace'
        ? answer.workspace
        : undefined
  return kept?.key ? { key: kept.key, name: kept.name } : undefined
}

/** Where *Open* leads for a page kept in `workspace`; undefined where no page is known. Pure. */
export const openPageIn = (base, page, workspace) =>
  page ? openThereAddress(pageAddress(base, page), workspace) : undefined

/**
 * The back office's toasts while a change made in Main is saved in a workspace. `quietly(run)`
 * takes away each success shown while `run` goes, `say(show)` shows one all the same, and
 * `free()` resolves once nothing is being saved.
 */
export function savedToasts() {
  const left = new WeakSet()
  let quiet = 0
  let saying = false
  const waiting = []

  return {
    /** Given every toast showing, as the notification context lists them. */
    watch(toasts) {
      for (const toast of toasts ?? []) {
        if (left.has(toast)) continue
        left.add(toast)
        if (quiet === 0 || saying || toast.color !== 'positive') continue
        // Later, so every reader of this list has had it before the next one comes.
        queueMicrotask(() => toast.element.dispatchEvent(new Event('closed')))
      }
    },
    async quietly(run) {
      quiet += 1
      try {
        return await run()
      } finally {
        quiet -= 1
        if (quiet === 0) for (const resolve of waiting.splice(0)) resolve()
      }
    },
    say(show) {
      saying = true
      try {
        return show()
      } finally {
        saying = false
      }
    },
    free: () => (quiet === 0 ? Promise.resolve() : new Promise((done) => waiting.push(done))),
  }
}

/**
 * Moves the tab to the workspace a change was saved in, then says so. What is to be said is
 * kept in the tab meanwhile, so a page that reloads on the way says it (`sayKept`). Where the
 * tab could not move, *Open* leads there.
 */
export async function moveAndSay(workspace, { switchTo, say, address, storage }) {
  keep(storage, workspace)
  try {
    await switchTo(workspace.key)
    say(workspace)
  } catch {
    say(workspace, openThereAddress(address, workspace))
  } finally {
    keep(storage, undefined)
  }
}

const KEPT_KEY = 'crombolo.saved-in'

function keep(storage, workspace) {
  try {
    if (workspace) storage?.setItem(KEPT_KEY, JSON.stringify(workspace))
    else storage?.removeItem(KEPT_KEY)
  } catch {}
}

/** Says what a reload cut short, once, where the tab is now in that workspace. */
export function sayKept({ storage, current, say }) {
  let kept
  try {
    kept = JSON.parse(storage?.getItem(KEPT_KEY) ?? 'null')
  } catch {}
  if (!kept) return
  keep(storage, undefined)
  if (kept.key && kept.key === current?.key) say(kept)
}
