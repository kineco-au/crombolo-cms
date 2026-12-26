/**
 * The preview window for a page the site's app draws (story 827): whether it is one, and whether the
 * app can be shown in it. An app that says nothing, as one that refuses to be framed does, is opened in
 * the window itself. docs/delivery-api.md, "The Preview button".
 */
import { callerAt, managementUrl, settled } from './api.js'

/** How long a page that has loaded may take to say it is there, and how long one may take to load. */
const QUIET = 2000
const LONGEST = 20000

const ask = callerAt(managementUrl, { workspace: true })

/** Whether the preview window was opened for a page the app draws. */
export const isInApp = (search = globalThis.location?.search ?? '') =>
  new URLSearchParams(search).get('in') === 'app'

/** The app's own address for the page this window was opened for; undefined where it has none. */
export async function appAddress(search = location.search) {
  const opened = new URLSearchParams(search)
  const asked = new URLSearchParams({ providerAlias: 'cromboloAppPreviewTab' })
  if (opened.get('culture')) asked.set('culture', opened.get('culture'))
  const { ok, body } = await settled(
    ask(`/document/${encodeURIComponent(opened.get('id') ?? '')}/preview-url?${asked}`),
  )
  return ok ? (body.url ?? undefined) : undefined
}

export class AppFrame {
  #timer
  #settled = false
  #show
  #leave
  #address

  /**
   * @param {{ show: () => void, leave: (url: string) => void, address?: () => Promise<string | undefined> }} options
   *   `show` uncovers the frame, `leave` takes the window to the app
   */
  constructor({ show, leave, address = appAddress }) {
    this.#show = show
    this.#leave = leave
    this.#address = address
    this.#wait(LONGEST)
  }

  #wait(ms) {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => this.#giveUp(), ms)
  }

  /** The frame has loaded something, which may be the browser's own page saying it was refused. */
  loaded() {
    if (!this.#settled) this.#wait(QUIET)
  }

  /** The app's page has answered: it is in the window from now on. */
  ready() {
    if (this.#settled) return
    this.stop()
    this.#show()
  }

  stop() {
    this.#settled = true
    clearTimeout(this.#timer)
  }

  async #giveUp() {
    if (this.#settled) return
    this.stop()
    const url = await this.#address()
    // With nowhere to go, the frame says why.
    if (url) this.#leave(url)
    else this.#show()
  }
}
