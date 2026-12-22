/**
 * Story 757: the label on every page a preview link's holder opens while the link lasts, saying
 * that it is a preview and offering the way out. It is markup and a form that posts, with no
 * script. Drawn as the answer leaves, so it is in no template's output and in nothing kept.
 * docs/rendering.md, "Preview".
 */
import {
  INTERCEPTED_CARD_END,
  INTERCEPTED_CLASS,
  PREVIEW_EXIT_PATH,
  PREVIEW_LABEL_CLASS,
} from '@crombolo/common'
import { escapeHtml, PRIVATE_NO_STORE } from '@crombolo/render'

/** The form's field naming the page it is on. */
export const PREVIEW_EXIT_PAGE = 'page'

const AT = `.${PREVIEW_LABEL_CLASS}`
const TOP = 2147483647

/**
 * Everything of the label's own starts from `all:initial`, so nothing of the site's reaches it.
 * On a phone the label and the card are a column at the bottom, whatever the card's height.
 */
const STYLE = `${AT}{all:initial;display:contents}
${AT} .bar{all:initial;position:fixed;inset:auto auto 28px 28px;z-index:${TOP};display:flex;align-items:center;gap:4px;box-sizing:border-box;max-width:calc(100vw - 440px);min-height:48px;padding:0 6px 0 18px;border:1px solid #e7dcd2;border-radius:999px;background:#fff;color:#25160e;box-shadow:0 8px 24px rgba(84,50,31,.18);font:14px/1.45 Lato,system-ui,-apple-system,"Segoe UI",sans-serif}
${AT} .said{all:unset;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
${AT} .bar form{all:unset;flex:none;display:block}
${AT} .bar button{all:unset;box-sizing:border-box;display:flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;color:#ad4f2c;font-weight:700;text-decoration:underline;white-space:nowrap;cursor:pointer}
${AT} .bar button:focus-visible{outline:2px solid #cb6f48;outline-offset:-2px}
@media (max-width:720px){
${AT}{position:fixed;inset:auto 14px 14px;z-index:${TOP};display:flex;flex-direction:column;gap:6px;pointer-events:none}
${AT} .bar{position:static;align-self:flex-start;max-width:100%;pointer-events:auto}
${AT}>.${INTERCEPTED_CLASS}{position:static;width:auto;pointer-events:auto}
}`

/** "Preview", or "Preview of Spring" from a link into a workspace. Pure. */
export const previewWords = (workspace: string | undefined): string =>
  workspace === undefined ? 'Preview' : `Preview of ${workspace}`

/** The label for a page, holding the card where the page has one. Pure. */
export function previewLabel(options: { workspace?: string; page: string; card?: string }): string {
  return `<div class="${PREVIEW_LABEL_CLASS}"><style>${STYLE}</style><div class="bar" role="region" aria-label="Preview"><span class="said">${escapeHtml(previewWords(options.workspace))}</span><form method="post" action="${PREVIEW_EXIT_PATH}"><input type="hidden" name="${PREVIEW_EXIT_PAGE}" value="${escapeHtml(options.page)}"><button type="submit">Exit preview</button></form></div>${options.card ?? ''}</div>`
}

/** A page with the label at its end, and its card, where it has one, moved in beside it. Pure. */
export function labelIn(html: string, label: { workspace?: string; page: string }): string {
  const opened = html.indexOf(`<dialog open class="${INTERCEPTED_CLASS}"`)
  const closed = opened < 0 ? -1 : html.indexOf(INTERCEPTED_CARD_END, opened)
  const until = closed < 0 ? -1 : closed + INTERCEPTED_CARD_END.length
  const card = until < 0 ? undefined : html.slice(opened, until)
  const rest = card === undefined ? html : `${html.slice(0, opened)}${html.slice(until)}`
  const drawn = previewLabel({ ...label, ...(card === undefined ? {} : { card }) })
  const end = rest.lastIndexOf('</body>')
  return end < 0 ? `${rest}${drawn}` : `${rest.slice(0, end)}${drawn}${rest.slice(end)}`
}

/** What a browser says it fetches a page for when the page is inside another. */
const FRAMED = new Set(['iframe', 'frame', 'embed', 'object', 'fencedframe'])

/**
 * Whether an answer is a page someone looks at: HTML that is in no frame, and not a file the
 * site serves in a sandbox, where a form could not post. Pure.
 */
export function mayLabel(request: Request, response: Response): boolean {
  if (request.method === 'HEAD' || !response.body) return false
  if (FRAMED.has(request.headers.get('sec-fetch-dest') ?? '')) return false
  const { headers } = response
  if (!(headers.get('content-type') ?? '').startsWith('text/html')) return false
  if (headers.has('content-encoding')) return false
  return !/(?:^|;)\s*sandbox\b/i.test(headers.get('content-security-policy') ?? '')
}

/** Whether a request is a browser going to a page, whose HTML may leave out its `<body>`. Pure. */
export const isNavigation = (request: Request): boolean => {
  const dest = request.headers.get('sec-fetch-dest')
  return dest === null
    ? (request.headers.get('accept') ?? '').includes('text/html')
    : dest === 'document'
}

/** The page with the label in it, kept by nothing; a part a script fetched, as it is. */
export async function withPreviewLabel(
  request: Request,
  response: Response,
  label: { workspace?: string; page: string },
): Promise<Response> {
  const html = await response.text()
  const { status, statusText } = response
  if (!html.includes('</body>') && !isNavigation(request))
    return new Response(html, { status, statusText, headers: response.headers })
  const headers = new Headers(response.headers)
  for (const name of [
    'content-length',
    'etag',
    'last-modified',
    'expires',
    'surrogate-control',
    'cdn-cache-control',
  ])
    headers.delete(name)
  headers.set('cache-control', PRIVATE_NO_STORE)
  return new Response(labelIn(html, label), { status, statusText, headers })
}
