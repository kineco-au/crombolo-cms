/**
 * Story 794: a site from before 0.111 says a workspace is merged, not published. What this crombolo
 * reads of one is asked for under that site's names and read under today's; what would publish
 * there under a name of today's is refused before anything is sent.
 */

import { CliError } from '../errors.ts'

/** What a site offers that says a workspace is published. */
export const SAYS_PUBLISH = 'workspace-publish'

type Call = (
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
) => Promise<Response>

type Json = Record<string, unknown>

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A route's path as a site from before 0.111 has it. Pure. */
export const pathBefore = (path: string): string =>
  path
    .replace(/^(workspaces\/(?:[^/?]+\/)?)publish(?=[/?]|$)/, '$1merge')
    .replace(/^comments\/published(?=\?|$)/, 'comments/merged')

const renamedKey = (value: Json, was: string, now: string): void => {
  if (value[was] === undefined) return
  value[now] = value[was]
  delete value[was]
}

/** A state, a kind or an ending as it is said now, on the thing itself and nothing it holds. */
function said(value: unknown): void {
  if (!isJson(value)) return
  if (value.state === 'merged') value.state = 'published'
  if (value.how === 'merged') value.how = 'published'
}

/** What a site from before 0.111 answered on `path`, in today's names. Pure but for `answer`. */
export function answerNow(path: string, answer: unknown): unknown {
  if (!isJson(answer)) return answer
  const items = Array.isArray(answer.items) ? answer.items : []
  if (/^changes(?:[/?]|$)/.test(path)) {
    for (const change of [answer, ...items])
      if (isJson(change) && change.kind === 'merge') change.kind = 'published-workspace'
    return answer
  }
  if (path.startsWith('comments/')) {
    for (const thread of Array.isArray(answer.threads) ? answer.threads : [])
      if (isJson(thread)) renamedKey(thread, 'merge', 'workspace')
    return answer
  }
  if (path.startsWith('workflows-switch') || Array.isArray(answer.merged))
    renamedKey(answer, 'merged', 'published')
  for (const one of [
    answer,
    answer.workspace,
    answer.request,
    answer.ended,
    ...items,
    ...(Array.isArray(answer.past) ? answer.past : []),
  ])
    said(one)
  for (const one of items) if (isJson(one)) said(one.request)
  return answer
}

/** A command only a site from 0.111 knows, refused at one from before it. */
export const siteTooOld = (site: string) =>
  new CliError(
    'refused',
    `${site} runs a crombolo from before 0.111, so it cannot be asked this. Nothing was written.`,
    { hint: 'Upgrade that site first, or use the crombolo it runs.' },
  )

/** `call`, for a site from before 0.111. */
export const throughNamesBefore =
  (call: Call, site: string): Call =>
  async (method, path, body, headers) => {
    if (method !== 'GET' && pathBefore(path) !== path) throw siteTooOld(site)
    const response = await call(method, pathBefore(path), body, headers)
    if (!response.ok || !/\bjson\b/.test(response.headers.get('content-type') ?? ''))
      return response
    const answer = answerNow(path, await response.json())
    const kept = new Headers(response.headers)
    kept.delete('content-length')
    kept.delete('content-encoding')
    return Response.json(answer, { status: response.status, headers: kept })
  }

/** A page's history from before 0.111, in today's names; one of today's as it is. */
export function historyNow<T extends object>(history: T): T {
  const answer = history as Json
  renamedKey(answer, 'merges', 'workspaces')
  for (const list of [answer.versions, answer.removed])
    for (const one of Array.isArray(list) ? list : [])
      if (isJson(one)) renamedKey(one, 'merge', 'workspace')
  return history
}
