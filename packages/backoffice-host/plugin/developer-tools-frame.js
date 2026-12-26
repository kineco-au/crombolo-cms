/**
 * How Page tools (story 800) talk to the page in the preview's frame, which may be on
 * another origin. Only that frame, at the origin its preview is on, is heard or spoken to; for a
 * page the site's app draws (story 827), at one of the origins its apps are set to be on. The page's
 * side is the script in `packages/server/src/developer-page.ts`, or `app-page-script.ts` in an app.
 */

export const DEVELOPER_MESSAGE = 'developer-tools'

const REPORT = /^[0-9a-f-]{36}$/i
const isObject = (value) => typeof value === 'object' && value !== null
const isDrawing = (id) => Number.isInteger(id) && id > 0

/** The origin a frame's preview is on, or undefined while it has none. */
export function originOfFrame(frame) {
  try {
    const { origin } = new URL(frame.src)
    return origin === 'null' ? undefined : origin
  } catch {
    return undefined
  }
}

/**
 * @param {{
 *   frame: () => any,
 *   ready: (report: string) => void,
 *   over: (id: number | null) => void,
 *   pick: (id: number) => void,
 *   posted?: () => void,
 *   overField?: (mark: number | null) => void,
 *   pickField?: (mark: number | null) => void,
 *   stopped?: () => void,
 *   apps?: readonly string[],
 *   readyApp?: (page: object, visit: string) => void,
 *   drawn?: (marks: number[]) => void,
 * }} heard the frame, and what is called for each thing its page says; `apps` are the origins an
 *   app's page may be on, where the frame shows one
 * @param {any} [on] the window the page's messages come to
 */
export function pageIn(
  {
    frame,
    ready,
    over,
    pick,
    posted,
    overField = () => {},
    pickField = () => {},
    stopped = () => {},
    apps,
    readyApp = () => {},
    drawn = () => {},
  },
  on = globalThis.window,
) {
  /** Where the app that last spoke is. */
  let app
  const originsOf = (from) => {
    const origin = originOfFrame(from)
    return apps ?? (origin ? [origin] : [])
  }
  const receive = (event) => {
    const from = frame()
    if (!from?.contentWindow || event.source !== from.contentWindow) return
    if (!originsOf(from).includes(event.origin)) return
    const said = event.data
    if (said?.crombolo !== DEVELOPER_MESSAGE) return
    if (apps) app = event.origin
    if (apps && said.does === 'ready' && isObject(said.page))
      readyApp(said.page, String(said.visit))
    else if (!apps && said.does === 'ready' && REPORT.test(said.report)) ready(said.report)
    if (said.does === 'drawn' && Array.isArray(said.ids)) drawn(said.ids.filter(isDrawing))
    const { id, field } = said
    if (said.does === 'over' && (id === null || isDrawing(id))) (field ? overField : over)(id)
    if (said.does === 'pick' && field && (id === null || isDrawing(id))) pickField(id)
    else if (said.does === 'pick' && !field && isDrawing(id)) pick(id)
    if (said.does === 'stop') stopped()
    if (said.does === 'posted') posted?.()
  }
  on.addEventListener('message', receive)
  const say = (does, more) => {
    const to = frame()
    if (!to) return
    // Which app a page is on is known once it has spoken.
    const origins = apps && app && does !== 'hello' ? [app] : originsOf(to)
    for (const origin of origins)
      to.contentWindow?.postMessage({ crombolo: DEVELOPER_MESSAGE, does, ...more }, origin)
  }
  return {
    /** Asks the page which report is its own, for a page that was there first. */
    hello: () => say('hello'),
    /** `off`, `pick` or `hover`, or `fields` for the parts that fields wrote. */
    mode: (mode) => say('mode', { mode }),
    outline: (shown, { dashed = false, scroll = false } = {}) =>
      say('outline', { shown, dashed, scroll }),
    /** What an app's page is to look for, as the server answered it. */
    parts: ({ parts, wholes, named }) => say('parts', { parts, wholes, named }),
    /** Has an app's page loaded again, wherever in the app it is. */
    reload: () => say('reload'),
    /** One of the preview's own addresses, on the origin it is on. */
    url: (path) => new URL(path, originOfFrame(frame() ?? {}) ?? globalThis.location?.href).href,
    stop: () => on.removeEventListener('message', receive),
  }
}
