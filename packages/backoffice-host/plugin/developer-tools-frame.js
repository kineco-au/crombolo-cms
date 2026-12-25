/**
 * How the developer tools (story 800) talk to the page in the preview's frame, which may be on
 * another origin. Only that frame, at the origin its preview is on, is heard or spoken to. The
 * page's side is the script in `packages/server/src/developer-page.ts`.
 */

export const DEVELOPER_MESSAGE = 'developer-tools'

const REPORT = /^[0-9a-f-]{36}$/i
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
 * }} heard the frame, and what is called for each thing its page says
 * @param {any} [on] the window the page's messages come to
 */
export function pageIn({ frame, ready, over, pick, posted }, on = globalThis.window) {
  const receive = (event) => {
    const from = frame()
    if (!from?.contentWindow || event.source !== from.contentWindow) return
    if (event.origin !== originOfFrame(from)) return
    const said = event.data
    if (said?.crombolo !== DEVELOPER_MESSAGE) return
    if (said.does === 'ready' && REPORT.test(said.report)) ready(said.report)
    if (said.does === 'over' && (said.id === null || isDrawing(said.id))) over(said.id)
    if (said.does === 'pick' && isDrawing(said.id)) pick(said.id)
    if (said.does === 'posted') posted?.()
  }
  on.addEventListener('message', receive)
  const say = (does, more) => {
    const to = frame()
    const origin = to && originOfFrame(to)
    if (origin)
      to.contentWindow?.postMessage({ crombolo: DEVELOPER_MESSAGE, does, ...more }, origin)
  }
  return {
    /** Asks the page which report is its own, for a page that was there first. */
    hello: () => say('hello'),
    /** `off`, `pick` or `hover`. */
    mode: (mode) => say('mode', { mode }),
    outline: (shown, { dashed = false, scroll = false } = {}) =>
      say('outline', { shown, dashed, scroll }),
    /** One of the preview's own addresses, on the origin it is on. */
    url: (path) => new URL(path, originOfFrame(frame() ?? {}) ?? globalThis.location?.href).href,
    stop: () => on.removeEventListener('message', receive),
  }
}
