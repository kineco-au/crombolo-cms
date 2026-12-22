/**
 * What a visit's scratch store keeps, served to that visit alone (story 733): an intercepted
 * e-mail as it would look, and an upload a wrapped operation took. Both came from elsewhere, so
 * neither may run anything in the site's origin. docs/rendering.md, "Following a journey".
 */
import { SCRATCH_EMAILS_PATH, SCRATCH_FILES_PATH } from '@crombolo/common'
import { type Db, type ScratchPlace, scratchRecord } from '@crombolo/data'
import type { HeldEmail } from './scratch-members.ts'
import type { HeldFile } from './scratch-own.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** An e-mail's own policy: pictures and its own styles, and nothing that runs or is sent. */
const EMAIL_POLICY = [
  'sandbox allow-popups allow-popups-to-escape-sandbox',
  "default-src 'none'",
  "img-src 'self' https: http: data:",
  "style-src 'unsafe-inline' https:",
  'font-src https: data:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ')

/** The kinds of file a browser shows without running anything of theirs. */
const SHOWN = /^(?:image\/(?!svg)[\w.+-]+|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/

const UNKEPT = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escapeText = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c)

/** An e-mail with no HTML as a mail program shows it: its words, with its addresses as links. Pure. */
export function textAsHtml(text: string): string {
  const drawn = text
    .split(/(https?:\/\/[^\s<>"]+)/)
    .map((part, at) =>
      at % 2 === 1 ? `<a href="${escapeText(part)}">${escapeText(part)}</a>` : escapeText(part),
    )
    .join('')
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:28px 32px;font:15px/1.5 system-ui,sans-serif;color:#1f1f1f"><div style="white-space:pre-wrap;overflow-wrap:anywhere">${drawn}</div></body></html>`
}

/** An e-mail's page, each link opening in a tab of its own, as from a mail program. */
export async function emailPage(email: Pick<HeldEmail, 'html' | 'text'>): Promise<string> {
  return new HTMLRewriter()
    .on('a[href], area[href]', {
      element(link) {
        if (link.getAttribute('href')?.startsWith('#')) return
        link.setAttribute('target', '_blank')
        link.setAttribute('rel', 'noopener')
      },
    })
    .transform(new Response(email.html || textAsHtml(email.text ?? '')))
    .text()
}

/** Answers one of the two addresses from the visit's store: not found for any other visit's. */
export async function serveScratch(
  db: Db,
  request: Request,
  pathname: string,
  place: ScratchPlace | undefined,
): Promise<Response> {
  const notFound = () => new Response('Not Found', { status: 404, headers: UNKEPT })
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  const isEmail = pathname.startsWith(`${SCRATCH_EMAILS_PATH}/`)
  const id = pathname.slice((isEmail ? SCRATCH_EMAILS_PATH : SCRATCH_FILES_PATH).length + 1)
  const [key = ''] = id.toLowerCase().split('/')
  if (!place || !UUID.test(key)) return notFound()
  if (isEmail) {
    const email = (await scratchRecord<HeldEmail>(db, place, 'email', key))?.data
    if (!email) return notFound()
    return new Response(await emailPage(email), {
      headers: {
        ...UNKEPT,
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': EMAIL_POLICY,
      },
    })
  }
  const file = (await scratchRecord<HeldFile>(db, place, 'file', key))?.data
  if (!file) return notFound()
  const shown = SHOWN.test(file.type)
  return new Response(Buffer.from(file.data, 'base64'), {
    headers: {
      ...UNKEPT,
      'content-type': /^[\w.+-]+\/[\w.+-]+(?:;\s*charset=[\w-]+)?$/.test(file.type)
        ? file.type
        : 'application/octet-stream',
      ...(shown ? {} : { 'content-security-policy': "default-src 'none'; sandbox" }),
    },
  })
}
