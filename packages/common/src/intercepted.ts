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

/** An e-mail Crombolo would have sent, kept with the visit's scratch store (story 733). */
export interface InterceptedEmail {
  /** Its key in the store. */
  id: string
  from: string
  to: string
  subject: string
}

/** One operation that was not performed: what it `does`, and what it `shows`, as text. */
export interface InterceptedOperation {
  does: string
  shows?: string
  /** The e-mail it is, which the card can open. */
  email?: InterceptedEmail
}

/** Where a visit is shown what its scratch store keeps: its e-mails, and its files (story 733). */
export const SCRATCH_EMAILS_PATH = '/crombolo/scratch/emails'
export const SCRATCH_FILES_PATH = '/crombolo/scratch/files'
/** Story 738: a cart's checkout off the live site, and the temporary orders it makes. */
export const SCRATCH_CHECKOUT_PATH = '/crombolo/scratch/checkout'
export const SCRATCH_ORDERS_PATH = '/crombolo/scratch/orders'

export const isScratchPath = (path: string): boolean =>
  path === SCRATCH_CHECKOUT_PATH ||
  [SCRATCH_EMAILS_PATH, SCRATCH_FILES_PATH, SCRATCH_ORDERS_PATH].some((under) =>
    path.startsWith(`${under}/`),
  )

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

/**
 * Story 757: the label a preview link's holder sees on every page, which holds the card too, so
 * that on a phone one is above the other. And where its *Exit preview* posts.
 */
export const PREVIEW_LABEL_CLASS = 'crombolo-preview'
export const PREVIEW_EXIT_PATH = '/crombolo/preview/exit'

const escapeText = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

const CARD = `.${INTERCEPTED_CLASS}`
const EMAIL = `${INTERCEPTED_CLASS}-email`
const FONT = '14px/1.45 Lato,system-ui,-apple-system,"Segoe UI",sans-serif'
const HEAD = (at: string, inset: string) =>
  `${at} .head{display:flex;align-items:center;background:#e8d5c6;margin:0;padding:0 4px 0 ${inset}}
${at} h2{flex:1;margin:0;padding:0;color:#54321f;font-family:inherit;font-size:15px;font-weight:700;line-height:1.45}
${at} .head button{width:44px;height:44px;margin:0;padding:0;border:0;background:transparent;color:#54321f;display:grid;place-items:center;cursor:pointer}`

const STYLE = `${CARD}{position:fixed;inset:auto 28px 28px auto;z-index:2147483647;margin:0;padding:0;border:1px solid #e7dcd2;border-radius:10px;background:#fff;color:#25160e;box-shadow:0 8px 24px rgba(84,50,31,.18);width:min(340px,calc(100vw - 56px));max-height:min(60vh,480px);overflow:auto;font:${FONT};text-align:left}
${HEAD(CARD, '16px')}
${CARD} .head form{margin:0}
${CARD} ul{list-style:none;margin:0;padding:0 16px 6px}
${CARD} li{display:flex;flex-direction:column;gap:2px;margin:0;padding:10px 0;border-bottom:1px solid #efe3d6}
${CARD} li:last-child{border-bottom:0}
${CARD} .does{font-weight:700}
${CARD} .shows{color:#5c4335;overflow-wrap:anywhere;white-space:pre-wrap}
${CARD} .see{align-self:flex-start;min-height:44px;margin:0 0 -10px;padding:10px 0;border:0;background:none;color:#ad4f2c;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer}
${CARD} button:focus-visible{outline:2px solid #cb6f48;outline-offset:2px}
.${EMAIL}{position:fixed;inset:0 0 0 auto;box-sizing:border-box;width:min(520px,100vw);height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;border-left:1px solid #e7dcd2;background:#fff7ea;color:#25160e;box-shadow:-8px 0 24px rgba(84,50,31,.18);overflow:hidden;font:${FONT}}
.${EMAIL}:popover-open{display:flex;flex-direction:column}
${HEAD(`.${EMAIL}`, '20px')}
.${EMAIL} .head{min-height:48px}
.${EMAIL} dl{display:flex;flex-direction:column;gap:6px;margin:0;padding:14px 20px;border-bottom:1px solid #efe3d6;background:#fff}
.${EMAIL} dl div{display:flex;gap:12px}
.${EMAIL} dt{min-width:64px;margin:0;color:#6b4d3d;font-size:13px;font-weight:400}
.${EMAIL} dd{margin:0;overflow-wrap:anywhere}
.${EMAIL} dl div:last-child dd{font-weight:700}
.${EMAIL} iframe{flex:1;min-height:0;margin:20px;border:1px solid #dfe6ea;border-radius:8px;background:#fff}`

const CROSS =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>'

/**
 * The card listing what a post intercepted: a `<dialog>` its own button closes, with no
 * script, so a page with a strict policy shows it too. Pure.
 */
export function interceptedCard(operations: readonly InterceptedOperation[]): string {
  return `<dialog open class="${INTERCEPTED_CLASS}" aria-labelledby="${INTERCEPTED_CLASS}-heading"><style>${STYLE}</style><div class="head"><h2 id="${INTERCEPTED_CLASS}-heading">${INTERCEPTED_HEADING}</h2><form method="dialog"><button aria-label="Close">${CROSS}</button></form></div><ul>${interceptedItems(operations)}</ul>${INTERCEPTED_CARD_END}`
}

/** What closes the card, where more of a request's operations join its list. */
export const INTERCEPTED_CARD_END = '</dialog>'

/** The card's list items, one per operation. Pure. */
export function interceptedItems(operations: readonly InterceptedOperation[]): string {
  return operations
    .map(
      (op) =>
        `<li><span class="does">${escapeText(op.does)}</span>${op.shows !== undefined ? `<span class="shows">${escapeText(op.shows)}</span>` : ''}${op.email ? emailPanel(op.email) : ''}</li>`,
    )
    .join('')
}

/**
 * *See the email* and the panel it opens beside the page, by the browser's own popover and so
 * with no script. The e-mail is a document of its own, held in a sandbox: it runs nothing and
 * reaches nothing of the page's, and its links open in a tab of their own.
 */
function emailPanel(email: InterceptedEmail): string {
  const id = `${EMAIL}-${escapeText(email.id)}`
  const row = (term: string, said: string) =>
    `<div><dt>${term}</dt><dd>${escapeText(said)}</dd></div>`
  return `<button type="button" class="see" popovertarget="${id}">See the email</button><aside popover id="${id}" class="${EMAIL}" aria-label="The email"><div class="head"><h2>Intercepted email</h2><button type="button" aria-label="Close" popovertarget="${id}" popovertargetaction="hide">${CROSS}</button></div><dl>${row('From', email.from)}${row('To', email.to)}${row('Subject', email.subject)}</dl><iframe src="${SCRATCH_EMAILS_PATH}/${encodeURIComponent(email.id)}" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" loading="lazy" title="${escapeText(email.subject)}"></iframe></aside>`
}

/** Shows the card in the page in a browser, in place of one already there. */
export function showIntercepted(operations: readonly InterceptedOperation[]): void {
  const body = globalThis.document?.body
  if (!body || operations.length === 0) return
  for (const old of body.querySelectorAll(`dialog.${INTERCEPTED_CLASS}`)) old.remove()
  const beside = body.querySelector(`.${PREVIEW_LABEL_CLASS}`) ?? body
  beside.insertAdjacentHTML('beforeend', interceptedCard(operations))
}
