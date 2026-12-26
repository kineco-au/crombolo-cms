/**
 * Story 395's routes. A host reports each change it applied to the served copy
 * (`PUT <plugin>/api/changes/served`) and reads back the newest (`GET`), and leaves
 * a person a notice of how it went (`POST <plugin>/api/notices`): each needs Apply
 * changes. The back office takes a person's own notices (`GET .../notices/mine`).
 */

import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  BackofficeNoticeRepository,
  ChangeRepository,
  type Db,
  ServedChangeRepository,
} from '@crombolo/data'
import { any, type Gate, read, routeTable, write } from './route-table.ts'
import { servedView } from './served-schema.ts'

export interface ServedApiOptions {
  /** Whether the caller may apply changes here, as the change routes decide it. */
  mayApply(principal: Principal): Promise<boolean>
  /** Story 543: asked before each write; refuses a content write on a locked site. */
  gate?: Gate
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const json = (body: unknown, status = 200) => Response.json(body, { status })
const refused = (message: string, status: number) => json({ message }, status)

const HERE = 'https://here.invalid'
// biome-ignore lint/suspicious/noControlCharactersInRegex: browsers drop some, and none is in a path
const DROPPED = /[\s\u0000-\u001f\u007f]/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CONTROL = /[\u0000-\u001f\u007f]/g

/**
 * Whether a path stays on this site however it is read: with whitespace and control characters
 * dropped, a backslash as a slash, dots resolved, and any of them encoded, more than once too.
 */
const staysHere = (path: string): boolean => {
  let read = path
  for (;;) {
    const plain = read.replace(DROPPED, '')
    try {
      const url = new URL(plain, HERE)
      if (url.origin !== HERE || url.pathname.startsWith('//')) return false
    } catch {
      return false
    }
    const decoded = plain.replace(/%([0-7][0-9a-f])/gi, (_, hex) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    if (decoded === read) return true
    read = decoded
  }
}

/** The most characters a notice's heading, and its button's label, may have. */
export const NOTICE_LIMITS = { headline: 60, linkLabel: 40 }

/** Plain words on one line: null for none, undefined when they are not that, or too long. */
const words = (value: unknown, max: number): string | null | undefined => {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const said = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()
  return said.length > max ? undefined : said || null
}

/** A link a notice may carry: a path in the back office, or a web address. Pure. */
export const noticeLink = (link: unknown): string | null | undefined => {
  if (link === undefined || link === null || link === '') return null
  if (typeof link !== 'string' || link.length > 1000) return undefined
  if (link.startsWith('/')) return staysHere(link) ? link : undefined
  try {
    const url = new URL(link)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

export function createServedApi(db: Db, options: ServedApiOptions) {
  const served = new ServedChangeRepository(db)
  const notices = new BackofficeNoticeRepository(db)

  async function servedRoute(request: Request, principal: Principal): Promise<Response> {
    if (!(await options.mayApply(principal)))
      return refused('Reporting what the live site holds needs the Apply changes right.', 403)
    if (request.method === 'PUT') {
      const body = (await request.json().catch(() => undefined)) as { key?: unknown } | undefined
      const key = typeof body?.key === 'string' ? body.key.trim() : ''
      if (!UUID.test(key)) return refused('Name the change applied there by its key.', 400)
      const held = await new ChangeRepository(db).held([key])
      if (!held.has(normaliseUuid(key))) return refused('There is no such change here.', 404)
      await served.report(key, principal.id)
    } else if (request.method !== 'GET') return new Response(null, { status: 405 })
    const newest = await served.newest()
    const view = await servedView(db)
    const waiting = new Set(
      [...(view?.pending.values() ?? [])].flatMap((i) => i.changes.map((c) => c.key)),
    )
    return json({
      newest: newest
        ? { key: newest.key, name: newest.name, reportedAt: newest.reportedAt.toISOString() }
        : null,
      waiting: waiting.size,
    })
  }

  async function post(request: Request, principal: Principal): Promise<Response> {
    if (!(await options.mayApply(principal)))
      return refused('Leaving someone a notice needs the Apply changes right.', 403)
    const body = (await request.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined
    const user = typeof body?.user === 'string' ? body.user.trim() : ''
    if (!UUID.test(user)) return refused('Name the person by their key.', 400)
    const message = typeof body?.message === 'string' ? body.message.trim() : ''
    if (!message || message.length > 1000)
      return refused('Say what happened, in at most 1000 characters.', 400)
    const kind = body?.kind ?? 'success'
    if (kind !== 'success' && kind !== 'failure' && kind !== 'info')
      return refused('A notice is a success, a failure or info.', 400)
    const headline = words(body?.headline, NOTICE_LIMITS.headline)
    if (headline === undefined)
      return refused(`A heading is at most ${NOTICE_LIMITS.headline} characters.`, 400)
    const link = noticeLink(body?.link)
    if (link === undefined) return refused('A link is a back office path or a web address.', 400)
    const linkLabel = words(body?.linkLabel, NOTICE_LIMITS.linkLabel)
    if (linkLabel === undefined)
      return refused(`A link's label is at most ${NOTICE_LIMITS.linkLabel} characters.`, 400)
    if (linkLabel && !link) return refused('A label needs the link it is for.', 400)
    const found = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', normaliseUuid(user))
      .execute()
    if (found.length === 0) return refused('There is no such person here.', 404)
    const id = await notices.add({ userKey: user, kind, message, link, headline, linkLabel })
    return json({ id }, 201)
  }

  interface Call {
    request: Request
    principal: Principal
  }

  const routes = routeTable<Call>([
    // The served report: how a locked site learns what it holds.
    any('served', 'allowed', ({ request, principal }) => servedRoute(request, principal)),
    write('POST', 'notices', 'allowed', ({ request, principal }) => post(request, principal)),
    read('notices/mine', async ({ principal }) => {
      const taken = await notices.take(principal.id)
      return json({
        items: taken.map((n) => ({
          kind: n.kind,
          message: n.message,
          link: n.link,
          headline: n.headline,
          linkLabel: n.linkLabel,
          createdAt: n.createdAt.toISOString(),
        })),
      })
    }),
  ])

  return {
    /** `served` under the changes path, and `notices` and `notices/mine`. */
    routes,

    /** Answers the route at `rest` under the changes path, if it is this one. */
    async changes(
      request: Request,
      principal: Principal,
      rest: string,
    ): Promise<Response | undefined> {
      return rest === '/served'
        ? routes.handle(request, 'served', { request, principal }, options.gate)
        : undefined
    },

    /** Answers `<plugin>/api/notices` and `/notices/mine`. */
    async notices(request: Request, principal: Principal, rest: string): Promise<Response> {
      if (rest === '' || rest === '/mine') {
        const answer = await routes.handle(
          request,
          `notices${rest}`,
          { request, principal },
          options.gate,
        )
        if (answer) return answer
      }
      return new Response(null, { status: rest === '' || rest === '/mine' ? 405 : 404 })
    },
  }
}
