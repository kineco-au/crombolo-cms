/**
 * Story 792: what "Saved to <workspace>" decides (`saved-in.js`), with nothing of the page
 * itself: its words, which publishing answers left the change in a workspace, where *Open*
 * leads, and holding back the toasts it takes the place of. Story 1115: which requests are a save
 * made in a workspace, said once for all that one press of *Save* sends.
 */
import { heldWrite } from './main-ask-model.js'
import { openThereAddress, pageAddress } from './open-in.js'
import { publishLabel, SEND_LABEL } from './workspace-request-model.js'

export const SAVED_IN_WORDS = {
  savedTo: (workspace) => `Saved to ${workspace}`,
  open: 'Open',
}

/**
 * What leads to the *Scheduling* of the workspace saved in, by its own view: as the button beside
 * its name reads (`besideName`), *Send for approval* where a workflow covers it. Pure.
 */
export const savedInPublish = (view) =>
  view?.covered && view.goLive?.state !== 'not-published'
    ? { label: SEND_LABEL, view: 'send' }
    : { label: `${publishLabel(view)}…`, view: 'publish' }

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
 * The back office's toasts while a change is saved in a workspace. `quietly(run)`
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

/** The Management API's own save: an item made, or written whole at its own address. */
const ITEM = /\/management\/api\/v[\d.]+\/[^/]+(\/[^/]+)?$/
/** What the back office's own routes do to an item that is no save of it. */
const NOT_A_SAVE = /\/(rollback|middleware\/move)$/

/** Whether a request saves something a workspace can hold: not a move, a delete or a version put back. Pure. */
export function savesAnItem(method, url) {
  if (method === 'DELETE' || !heldWrite(method, url)) return false
  const { pathname } = new URL(url, 'http://localhost/')
  if (!pathname.includes('/management/api/')) return !NOT_A_SAVE.test(pathname)
  const own = ITEM.exec(pathname)
  return Boolean(own) && (method === 'PUT') === Boolean(own[1])
}

/**
 * Story 1115: says where a save made in a workspace went, in place of what its screen says, once
 * all that was sent with it is answered. Where any of it failed the screen's refusal is all that
 * is said. `together(run)` holds what a screen saves one after another as one save.
 *
 * @param {{ current: () => { key: string, name: string } | null | undefined, quietly: (run: () => Promise<unknown>) => Promise<unknown>, say: (workspace: any) => void, settle: () => Promise<unknown> }} does
 */
export function savesSaid({ current, quietly, say, settle }) {
  let going
  const sent = new WeakMap()

  const finish = async (went) => {
    let seen
    do {
      seen = went.sent
      await settle()
    } while (went.waiting > 0 || went.sent !== seen)
    if (going === went) going = undefined
  }

  const begin = () => {
    const to = current()
    if (!to) return undefined
    if (going?.to.key !== to.key) {
      const went = { to, sent: 0, waiting: 0, saved: false, failed: false }
      going = went
      void quietly(() => finish(went)).then(() => {
        if (went.saved && !went.failed) say(went.to)
      })
    }
    going.sent += 1
    going.waiting += 1
    return going
  }

  const answered = (request, ok) => {
    const went = sent.get(request)
    if (!went) return
    sent.delete(request)
    went.waiting -= 1
    if (ok) went.saved = true
    else went.failed = true
  }

  return {
    onRequest(request) {
      const went = savesAnItem(request.method, request.url) ? begin() : undefined
      if (went) sent.set(request, went)
      return request
    },
    onResponse(response, request) {
      answered(request, response?.ok === true)
      return response
    },
    onError(error, _response, request) {
      answered(request, false)
      return error
    },
    async together(run) {
      const went = begin()
      try {
        return await run()
      } catch (error) {
        if (went) went.failed = true
        throw error
      } finally {
        if (went) went.waiting -= 1
      }
    },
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
