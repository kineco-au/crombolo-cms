/**
 * Story 725: where a request or a job is, for `interceptable`, the line logged for each
 * operation it intercepts, and the card that lists them to whoever posted, carried to the
 * page in a signed cookie that lasts a minute and goes once the page has shown it.
 * docs/rendering.md, "Performed only on the live site".
 */
import { expireCookie } from '@crombolo/auth'
import {
  INTERCEPTED_CARD_END,
  INTERCEPTED_CLASS,
  type InterceptedOperation,
  type InterceptPlace,
  interceptedCard,
  interceptedItems,
  isLivePlace,
} from '@crombolo/common'
import { interceptionScope } from '@crombolo/render'
import { readSignedFlash, writeSignedFlash } from './form-submit.ts'
import { logger } from './logging.ts'

/** The cookie the list returns to the page in. */
export const INTERCEPTED_COOKIE = 'crombolo-intercepted'

/** The most a card lists; the rest are in the log. */
const MOST = 20

/** `the workspace "Spring"`, `the preview of the workspace "Spring"`, `Main's preview`. Pure. */
export function placeWords(place: InterceptPlace): string {
  if (place.workspace === undefined) return place.preview ? "Main's preview" : 'the live site'
  return place.preview
    ? `the preview of the workspace "${place.workspace}"`
    : `the workspace "${place.workspace}"`
}

const log = logger('intercepted')

/**
 * Runs code at a place: what it wraps is performed on the live site and intercepted elsewhere,
 * each one logged at info as `from` and what it `does`, never what it `shows`.
 */
export function interceptIn<T>(
  place: InterceptPlace,
  from: string,
  run: () => T,
  intercepted: InterceptedOperation[] = [],
): T {
  return interceptionScope(
    {
      place,
      intercepted,
      record: (operation) =>
        log.info('Intercepted "{does}" in {place}, from {from}', {
          does: operation.does,
          place: placeWords(place),
          from,
        }),
    },
    run,
  )
}

/** Whether a place intercepts anything. */
export const intercepts = (place: InterceptPlace | undefined): place is InterceptPlace =>
  place !== undefined && !isLivePlace(place)

/** The cookie carrying a post's list to the page it returns to. */
export function interceptedCookie(
  secret: string,
  operations: readonly InterceptedOperation[],
  secure: boolean,
): string {
  const list = operations.slice(0, MOST)
  const value = writeSignedFlash(secret, { list }, [
    { list: list.map(({ does }) => ({ does })) },
    { list: list.slice(0, 3).map(({ does }) => ({ does: does.slice(0, 200) })) },
  ])
  return `${INTERCEPTED_COOKIE}=${value}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** The list a cookie holds, when its signature holds and it is fresh. */
export function readInterceptedCookie(
  secret: string,
  cookie: string | undefined,
): InterceptedOperation[] | undefined {
  const flash = readSignedFlash<{ list?: unknown }>(secret, cookie)
  if (!flash || !Array.isArray(flash.list)) return undefined
  const list = flash.list.filter(
    (op): op is InterceptedOperation =>
      typeof op === 'object' &&
      op !== null &&
      typeof (op as InterceptedOperation).does === 'string' &&
      ((op as InterceptedOperation).shows === undefined ||
        typeof (op as InterceptedOperation).shows === 'string'),
  )
  return list.length > 0 ? list : undefined
}

/** The cookie's end, once its page has shown the list. */
export const interceptedCookieGone = (secure: boolean): string =>
  expireCookie(INTERCEPTED_COOKIE, secure)

const isHtml = (response: Response) =>
  (response.headers.get('content-type') ?? '').startsWith('text/html')

/** The page with the operations in its card: the one already there, else a new one before `</body>`. Pure. */
export function cardIn(html: string, operations: readonly InterceptedOperation[]): string {
  const opened = html.indexOf(`<dialog open class="${INTERCEPTED_CLASS}"`)
  const closing = opened < 0 ? -1 : html.indexOf(`</ul>${INTERCEPTED_CARD_END}`, opened)
  if (closing >= 0)
    return `${html.slice(0, closing)}${interceptedItems(operations.slice(0, MOST))}${html.slice(closing)}`
  const card = interceptedCard(operations.slice(0, MOST))
  const end = html.lastIndexOf('</body>')
  return end < 0 ? `${html}${card}` : `${html.slice(0, end)}${card}${html.slice(end)}`
}

/** A page with the card in it; anything else as it is. */
export async function withInterceptedCard(
  response: Response,
  operations: readonly InterceptedOperation[],
): Promise<Response> {
  if (operations.length === 0 || !response.body || !isHtml(response)) return response
  const drawn = cardIn(await response.text(), operations)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('etag')
  headers.set('cache-control', 'private, no-store')
  return new Response(drawn, { status: response.status, statusText: response.statusText, headers })
}

/**
 * What a request's answer carries of what it intercepted: a redirect, the cookie for the page
 * it goes to; a page, the card. Anything else, such as JSON, only the log.
 */
export async function answerIntercepted(
  response: Response,
  operations: readonly InterceptedOperation[],
  cookie: (operations: readonly InterceptedOperation[]) => string,
): Promise<Response> {
  if (operations.length === 0) return response
  if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
    const headers = new Headers(response.headers)
    headers.append('set-cookie', cookie(operations))
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }
  return withInterceptedCard(response, operations)
}
