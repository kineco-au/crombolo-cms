/**
 * A write to Main of what a workspace can hold, told from any other request (story 1126). The
 * harness refuses one unless its site says it is about that: `writesMain`.
 */
import { WORKSPACE_OPERATIONS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { MANAGEMENT_API_PATH } from '@crombolo/core'

/** Asked with a POST or PUT and changing nothing; and what stays Main's: member types, and languages (946). */
const NOT_WRITES = /Validate$|AvailableCompositions$|MemberType|Language/

interface Route {
  id: string
  method: string
  pattern: RegExp
  /** How many of its parts are named: the most is the one meant, as `document/sort` is. */
  named: number
}

const PARAMETER = /^\{[^}]+\}$/
const routes: Route[] = listOperations(loadSpec())
  .filter(
    ({ operationId, method }) =>
      method !== 'get' && WORKSPACE_OPERATIONS.has(operationId) && !NOT_WRITES.test(operationId),
  )
  .map(({ operationId, method, path }) => {
    const parts = path.slice(MANAGEMENT_API_PATH.length + 1).split('/')
    return {
      id: operationId,
      method: method.toUpperCase(),
      pattern: new RegExp(
        `^${parts.map((p) => (PARAMETER.test(p) ? '[^/]+' : p)).join('/')}$`,
        'i',
      ),
      named: parts.filter((p) => !PARAMETER.test(p)).length,
    }
  })
  .sort((a, b) => b.named - a.named)

/** The operation a request does to Main that a workspace could hold; none for any other. */
export function writeToMain(method: string, path: string, headers: Headers): string | undefined {
  if (headers.get('crombolo-workspace')) return undefined
  const at = /\/management\/api\/v1\/([^?#]+)/.exec(path)?.[1]
  if (!at) return undefined
  return routes.find((r) => r.method === method && r.pattern.test(at.replace(/\/$/, '')))?.id
}
