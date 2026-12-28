/** A request's ids in their stored form, read once, before anybody's rights are asked (story 988). */
import type { OperationInfo } from '@crombolo/contracts'
import { storedUuid } from '@crombolo/core'

type Params = Readonly<Record<string, string>>

/** A body with the ids at `path` stored; the same one where they were already. */
function storedAt(body: unknown, [step, ...rest]: readonly string[]): unknown {
  if (step === undefined) return typeof body === 'string' ? (storedUuid(body) ?? body) : body
  if (body === null || typeof body !== 'object') return body
  if (step === '*') {
    if (!Array.isArray(body)) return body
    const items = body.map((item) => storedAt(item, rest))
    return items.some((item, i) => item !== body[i]) ? items : body
  }
  const held = body as Record<string, unknown>
  if (!Object.hasOwn(held, step)) return body
  const value = storedAt(held[step], rest)
  return value === held[step] ? body : { ...held, [step]: value }
}

function storedUrl(operation: OperationInfo, request: Request): string {
  const url = new URL(request.url)
  const names = operation.path.split('/').filter(Boolean)
  const segments = url.pathname.split('/').filter(Boolean)
  const stored = segments.map((segment, i) =>
    operation.ids?.path.some((name) => names[i] === `{${name}}`)
      ? (storedUuid(decodeURIComponent(segment)) ?? segment)
      : segment,
  )
  let changed = stored.some((segment, i) => segment !== segments[i])
  if (changed) url.pathname = `/${stored.join('/')}`
  for (const name of operation.ids?.query ?? []) {
    const given = url.searchParams.getAll(name)
    const ids = given.map((value) => storedUuid(value) ?? value)
    if (ids.every((value, i) => value === given[i])) continue
    changed = true
    url.searchParams.delete(name)
    for (const value of ids) url.searchParams.append(name, value)
  }
  return changed ? url.href : request.url
}

/**
 * The parameters and request with every id the contract places in the path, the query or the body
 * as it is stored, whichever way it was written: the same request where they all were. What is not
 * an id is left for the operation to answer.
 */
export async function withStoredIds(
  operation: OperationInfo,
  params: Params,
  request: Request,
): Promise<{ params: Params; request: Request }> {
  const url = storedUrl(operation, request)
  const paths = operation.ids?.body ?? []
  let body: string | undefined
  if (paths.length > 0 && request.body) {
    const sent = await request
      .clone()
      .json()
      .catch(() => undefined)
    const stored = paths.reduce(storedAt, sent as unknown)
    if (stored !== sent) body = JSON.stringify(stored)
  }
  if (url === request.url && body === undefined) return { params, request }
  const headers = new Headers(request.headers)
  const kept = body === undefined && request.body ? await request.clone().arrayBuffer() : body
  headers.delete('content-length')
  return {
    params: Object.fromEntries(
      Object.entries(params).map(([name, value]) => [
        name,
        operation.ids?.path.includes(name) ? (storedUuid(value) ?? value) : value,
      ]),
    ),
    request: new Request(url, {
      method: request.method,
      headers,
      signal: request.signal,
      ...(kept === undefined ? {} : { body: kept }),
    }),
  }
}
