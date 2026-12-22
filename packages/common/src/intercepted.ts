/**
 * What a post off the live site did not perform (story 725): where it was posted from, each
 * operation `interceptable` held back, and the card the page shows its poster afterwards.
 * docs/rendering.md, "Performed only on the live site".
 */

/** Where a request was made: the live site is no preview and no workspace. */
export interface InterceptPlace {
  /** An editor looking at a draft, in Main or in a workspace. */
  preview: boolean
  /** The workspace's name; undefined in Main. */
  workspace: string | undefined
  /** The workspace's key, where it is known (story 727); undefined in Main. */
  workspaceKey?: string
}

/** One operation that was not performed: what it `does`, and what it `shows`, as text. */
export interface InterceptedOperation {
  does: string
  shows?: string
}

/** The live site, where every wrapped operation is performed. */
export const LIVE_PLACE: InterceptPlace = Object.freeze({ preview: false, workspace: undefined })

/** Whether a place is the live site. Pure. */
export const isLivePlace = (place: InterceptPlace): boolean =>
  !place.preview && place.workspace === undefined

/** What an operation `shows`, as the card prints it: text as it is, anything else as JSON. Pure. */
export function showsText(shows: unknown): string | undefined {
  if (shows === undefined || shows === null) return undefined
  if (typeof shows === 'string') return shows
  try {
    return JSON.stringify(shows) ?? String(shows)
  } catch {
    return String(shows)
  }
}

/** The card's heading. */
export const INTERCEPTED_HEADING = 'Intercepted, not performed'

/** The card's own class, so a page draws one at a time. */
export const INTERCEPTED_CLASS = 'crombolo-intercepted'

const escapeText = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

const STYLE = `.${INTERCEPTED_CLASS}{position:fixed;inset:auto 16px 16px auto;z-index:2147483647;margin:0;padding:0;border:0;border-radius:10px;background:#fff;color:#1f1f1f;box-shadow:0 6px 24px rgba(0,0,0,.18);width:min(360px,calc(100vw - 32px));max-height:min(60vh,480px);overflow:auto;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left}
.${INTERCEPTED_CLASS} h2{margin:0;padding:10px 14px;background:#e8d5c6;color:#54321f;font-size:14px;font-weight:600;line-height:1.4;border-radius:10px 10px 0 0}
.${INTERCEPTED_CLASS} ul{list-style:none;margin:0;padding:6px 14px}
.${INTERCEPTED_CLASS} li{padding:6px 0;border-bottom:1px solid #eee}
.${INTERCEPTED_CLASS} li:last-child{border-bottom:0}
.${INTERCEPTED_CLASS} .does{display:block;font-weight:600}
.${INTERCEPTED_CLASS} .shows{display:block;color:#555;overflow-wrap:anywhere;white-space:pre-wrap}
.${INTERCEPTED_CLASS} form{display:flex;justify-content:flex-end;margin:0;padding:0 14px 12px}
.${INTERCEPTED_CLASS} button{font:inherit;padding:4px 14px;border:1px solid #54321f;border-radius:6px;background:#fff;color:#54321f;cursor:pointer}`

/**
 * The card listing what a post intercepted: a `<dialog>` its own button closes, with no
 * script, so a page with a strict policy shows it too. Pure.
 */
export function interceptedCard(operations: readonly InterceptedOperation[]): string {
  return `<dialog open class="${INTERCEPTED_CLASS}" aria-labelledby="${INTERCEPTED_CLASS}-heading"><style>${STYLE}</style><h2 id="${INTERCEPTED_CLASS}-heading">${INTERCEPTED_HEADING}</h2><ul>${interceptedItems(operations)}</ul>${INTERCEPTED_CARD_END}`
}

/** What closes the card's list, where more of a request's operations join it. */
export const INTERCEPTED_CARD_END = '<form method="dialog"><button>Close</button></form></dialog>'

/** The card's list items, one per operation. Pure. */
export function interceptedItems(operations: readonly InterceptedOperation[]): string {
  return operations
    .map(
      (op) =>
        `<li><span class="does">${escapeText(op.does)}</span>${op.shows !== undefined ? `<span class="shows">${escapeText(op.shows)}</span>` : ''}</li>`,
    )
    .join('')
}

/** Shows the card in the page in a browser, in place of one already there. */
export function showIntercepted(operations: readonly InterceptedOperation[]): void {
  const body = globalThis.document?.body
  if (!body || operations.length === 0) return
  for (const old of body.querySelectorAll(`dialog.${INTERCEPTED_CLASS}`)) old.remove()
  body.insertAdjacentHTML('beforeend', interceptedCard(operations))
}
