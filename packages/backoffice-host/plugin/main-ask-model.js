/**
 * Story 1114: a change asked for in Main's trees and lists of something a workspace can hold is
 * asked about before it is made, and made in the workspace chosen (`main-ask.js`). Which requests
 * those are, by method and address, is checked against the server's own list in
 * `tests/main-ask.test.ts`. docs/workspaces.md, "Main in the back office".
 */
import { newName } from './main-read-only-model.js'

const HEADER = 'Crombolo-Workspace'

/** The kinds a workspace holds, as the Management API names them, and what each is listed by. */
const HELD = {
  document: 'page',
  'document-blueprint': 'library',
  'document-type': 'types',
  'document-version': 'page',
  media: 'media',
  'media-type': 'types',
  element: 'library',
  'element-version': 'library',
  'data-type': 'types',
  template: 'types',
  'partial-view': 'types',
  script: 'types',
  stylesheet: 'types',
}

const FILES = new Set(['partial-view', 'script', 'stylesheet'])

/** What is done to one of them and changes nothing, or is Main's alone, after its key or in its place. */
const NOT_HELD =
  /^(folder|validate|available-compositions|query)(\/|$)|\/(domains|notifications|validate|prevent-cleanup)$/

/** A type or blueprint moved in its tree, which no workspace holds. */
const MOVED_IN_MAIN = new Set(['document-type', 'media-type', 'data-type', 'document-blueprint'])

/** Deleted for good, which only the recycle bin offers, and which Main does at once. */
const FROM_THE_BIN = new Set(['document', 'media', 'element'])

/** The back office's own routes that change what a workspace holds, and what each is listed by. */
const OWN = [
  [/^types\/(?!tree-|member\/)(?!.*\/check$).+/, 'types'],
  [/^site-forms\/new$/, 'types'],
  [/^seo\/type$/, 'types'],
  [/^middleware\/move$/, 'types'],
  [/^seo\/settings$/, 'settings', 'settings/seo.jsonl'],
  [/^media-access\/[^/]+$/, 'settings', 'settings/media-access.jsonl'],
  [/^synonyms(\/|$)/, 'settings', 'settings/synonyms.jsonl'],
  [/^history\/content\/versions\/([^/]+)\/rollback$/, 'page'],
  [/^media-history\/[^/]+\/versions\/[^/]+\/rollback$/, 'media'],
]

const KEY = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i

const decoded = (text) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * What a request changes that a workspace can hold, or undefined: the `kind` the server lists
 * workspaces by, the `item` as its tree names it, and the Management API's `type` of it; a version
 * put back says which `version`, its item to be asked for. Pure.
 */
export function heldWrite(method, url) {
  if (method === 'GET' || method === 'HEAD') return undefined
  const { pathname } = new URL(url, 'http://localhost/')
  const api = /\/management\/api\/v[\d.]+\/([^/]+)(?:\/(.*))?$/.exec(pathname)
  if (api) {
    const [, type, rest = ''] = api
    const kind = HELD[type]
    if (!kind || NOT_HELD.test(rest)) return undefined
    if (MOVED_IN_MAIN.has(type) && /\/move$/.test(rest)) return undefined
    if (method === 'DELETE' && FROM_THE_BIN.has(type) && !rest.includes('/')) return undefined
    if (type.endsWith('-version')) return { kind, type, item: '', version: KEY.exec(rest)?.[0] }
    const item = FILES.has(type) ? decoded(rest.split('/')[0]) : (KEY.exec(rest)?.[0] ?? '')
    return { kind, type, item }
  }
  const own = /\/crombolo\/api\/(.*)$/.exec(pathname)?.[1]
  const found = own && OWN.find(([at]) => at.test(own))
  if (!found) return undefined
  const [at, kind, file] = found
  const version = at.exec(own)?.[1]
  if (kind === 'page') return { kind, item: '', version }
  return { kind, item: file ?? KEY.exec(own)?.[0] ?? '' }
}

/** What goes with a change on its way to a workspace, changing nothing itself: reads, uploads, checks. */
const goesWith = ({ method, url }) =>
  method === 'GET' ||
  /\/(temporary-file|validate)(\/|$)/.test(new URL(url, 'http://localhost/').pathname)

/** The name in what is being made, as it is sent; undefined where it has none. Pure. */
export function nameSent(body) {
  const name = body?.variants?.find?.((v) => v?.name)?.name ?? body?.name
  return typeof name === 'string' && name.trim() ? name.trim() : undefined
}

/** A file's own name, from the path its tree names it by. Pure. */
export const fileNamed = (path) => String(path).split('/').filter(Boolean).pop() ?? ''

const NEW = {
  document: 'New page',
  'document-blueprint': 'New blueprint',
  media: 'New media',
  element: 'New Library item',
  'document-type': 'New content type',
  'media-type': 'New media type',
  'data-type': 'New data type',
  template: 'New template',
  'partial-view': 'New component',
  script: 'New script',
  stylesheet: 'New stylesheet',
  actions: 'New action',
  routes: 'New route',
  middleware: 'New middleware',
}

/**
 * What an address opens a new one of, that a workspace can hold: `{ kind, named }`, or undefined
 * where it opens anything else. Pure.
 */
export function makes(url) {
  const { pathname, search } = new URL(url, 'http://localhost/')
  const type =
    /\/workspace\/([^/]+)\/create(\/|$)/.exec(pathname)?.[1] ??
    (/[?&]new(=|&|$)/.test(search)
      ? /\/structure\/(actions|routes|middleware)$/.exec(pathname)?.[1]
      : undefined)
  const named = NEW[type]
  return named
    ? { kind: HELD[type] === 'page' ? 'library' : (HELD[type] ?? 'types'), named }
    : undefined
}

/** Thrown for a request the person stopped: the back office's client takes it as a cancel. */
export const cancelled = () => new DOMException('Cancelled', 'AbortError')

/**
 * The asking, given what it does. `known(write)` finds a version's item. `ask(write)` answers the workspace chosen, `{ key, name }`, one
 * to make, `{ create: true }`, or undefined for *Cancel*. What is asked for together (several
 * pages moved, a type and its template) is asked once and goes to one workspace; when the last of
 * it is answered the tab goes there. A workspace made for a change that was refused is discarded.
 */
export function mainAsk({
  inWorkspace,
  stands,
  known = async (write) => write,
  ask,
  nameOf,
  open,
  discard,
  switchTo,
  stopped,
  settle,
  quietly = (run) => run(),
}) {
  let choosing
  let going
  let stopping = 0

  const stop = () => {
    stopping += 1
    void settle().then(() => {
      stopping -= 1
    })
    return cancelled()
  }

  const choose = async (write, body) => {
    const { locked, offered } = await stands()
    if (locked) return { main: true }
    if (!offered) {
      stopped()
      return undefined
    }
    const item = await known(write).catch(() => ({ ...write, version: undefined }))
    const picked = await ask(item)
    if (!picked) return undefined
    if (!picked.create) return { ...picked, made: false }
    const named = nameSent(body) ?? (await nameOf(item).catch(() => undefined))
    return { ...(await open(newName(named), { free: true })), made: true }
  }

  /** Once nothing sent there is still to be answered, for a moment: the tab follows, or it is discarded. */
  const finish = async (went) => {
    let seen
    do {
      seen = went.sent
      await settle()
    } while (went.waiting > 0 || went.sent !== seen)
    going = undefined
    if (went.saved) await switchTo({ key: went.key, name: went.name })
    else if (went.made) await discard(went.key).catch(() => {})
  }

  const send = (request, write) => {
    request.headers.set(HEADER, going.key)
    if (!write) return request
    going.sent += 1
    going.waiting += 1
    going.of.add(request)
    if (going.sent === 1) {
      const went = going
      void quietly(() => finish(went))
    }
    return request
  }

  const onRequest = async (request) => {
    if (request.headers.get(HEADER) || inWorkspace()) return request
    const write = heldWrite(request.method, request.url)
    if (going) return write || goesWith(request) ? send(request, write) : request
    if (!write) return request
    if (stopping > 0) throw stop()
    choosing ??= request
      .clone()
      .json()
      .catch(() => undefined)
      .then((body) => choose(write, body))
      .finally(() => {
        choosing = undefined
      })
    const chosen = await choosing
    if (!chosen) throw stop()
    if (chosen.main) return request
    going ??= { ...chosen, sent: 0, waiting: 0, saved: false, of: new WeakSet() }
    return send(request, write)
  }

  const answered = (request, saved) => {
    if (!going?.of.has(request)) return
    going.of.delete(request)
    going.waiting -= 1
    if (saved) going.saved = true
  }

  return {
    onRequest,
    onResponse: (response, request) => {
      answered(request, response?.ok === true)
      return response
    },
    onError: (error, _response, request) => {
      answered(request, false)
      return error
    },
    choose,
  }
}

/**
 * Before the screen of a new item opens in Main: the address is held back, a workspace chosen, and
 * the same address opened there. `target` tells of every change of address before it is made, and
 * `here` answers the address now.
 */
export function asksBeforeNew({ target, here, inWorkspace, choose, switchTo, discard, go }) {
  let asking = false
  let passing = false
  const before = (event) => {
    const url = event.detail?.url
    if (!url || passing || inWorkspace() || event.defaultPrevented) return
    const made = makes(new URL(url, here()).toString())
    // One already open, whose tabs change the address: its own bar holds the button.
    if (!made || makes(here())) return
    event.preventDefault()
    if (asking) return
    asking = true
    void (async () => {
      const chosen = await choose({ kind: made.kind, item: '' }, { name: made.named })
      if (!chosen) return
      if (!chosen.main)
        try {
          await switchTo(chosen.key)
        } catch (error) {
          if (chosen.made) await discard(chosen.key).catch(() => {})
          throw error
        }
      passing = true
      try {
        go(url)
      } finally {
        passing = false
      }
    })()
      .catch(() => {})
      .finally(() => {
        asking = false
      })
  }
  target.addEventListener('willchangestate', before)
  return () => target.removeEventListener('willchangestate', before)
}
