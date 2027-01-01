/**
 * RFC 7807 Problem Details as Umbraco emits them: `type` is the literal string
 * "Error", never a URI, plus Umbraco's own extension members.
 */
import { WORKFLOW_KIND_WORDS, type WorkflowKind } from './workflows.ts'

export interface ProblemDetails {
  type: string
  title: string
  status: number
  detail?: string
  instance?: string
  /** The domain operation status enum name, e.g. "NotFound". */
  operationStatus?: string
  /** Validation failures keyed by JSON path into the request model. */
  errors?: Record<string, string[]>
  invalidProperties?: string[]
  failedBranchItems?: Array<{ id: string; operationStatus: string }>
  /**
   * Story 669: the workflow covering the page a write to Main was refused for; `workspaceOnly` in
   * its place where Main takes changes only from a workspace.
   */
  covered?: {
    workflow?: string
    workspaceOnly?: true
    /** No workspace takes it, so there is none to offer (story 906). */
    mainOnly?: boolean
    page: string
    key: string | null
  }
  /** Story 789: the scheduled changes a write to Main is in the way of, and when each goes live. */
  scheduled?: readonly unknown[]
  /** Story 1109: this server takes no writes until it is restarted. */
  restart?: true
  /** The refusal in one sentence, for a client that reads only that. */
  message?: string
}

export const PROBLEM_TYPE = 'Error'

export function problemDetails(
  init: Omit<ProblemDetails, 'type'> & { type?: string },
): ProblemDetails {
  return { type: PROBLEM_TYPE, ...init }
}

export function problemResponse(problem: ProblemDetails, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: { ...headers, 'content-type': 'application/problem+json; charset=utf-8' },
  })
}

/** The title of a direct write's refusal where Main takes changes only from a workspace. */
export const MAIN_MERGE_ONLY_TITLE = 'Main takes changes only from a workspace'

/**
 * Story 669: a write to Main of a page a workflow covers, made in a workspace instead. Story
 * 684: of an item of a kind a workflow covers, titled by the kind.
 */
export const coveredProblem = (
  covered: {
    workflow?: string
    workspaceOnly?: true
    page: string
    key: string | null
    kind?: WorkflowKind
    mainOnly?: boolean
  },
  detail: string,
) =>
  problemDetails({
    title: covered.workspaceOnly
      ? MAIN_MERGE_ONLY_TITLE
      : covered.kind
        ? `${covered.workflow} covers ${WORKFLOW_KIND_WORDS[covered.kind]}`
        : `${covered.workflow} covers this page`,
    status: 409,
    detail,
    operationStatus: 'Covered',
    covered,
  })

/** Contention that outlasted the wait: the caller may simply try again. */
export const serviceBusy = (detail: string) =>
  problemDetails({ title: 'Service Unavailable', status: 503, detail, operationStatus: 'Busy' })

export const notFound = (title = 'Not Found', detail?: string) =>
  problemDetails({ title, status: 404, detail, operationStatus: 'NotFound' })

export const unauthorized = (detail = 'Authentication is required.') =>
  problemDetails({ title: 'Unauthorized', status: 401, detail, operationStatus: 'Unauthorized' })

export const notImplemented = (operationId: string) =>
  problemDetails({
    title: 'Not implemented',
    status: 501,
    detail: `Operation '${operationId}' is declared in the contract but not implemented yet.`,
    operationStatus: 'NotImplemented',
  })

/**
 * Umbraco rejects a skip that is not a multiple of take, and the backoffice
 * relies on that contract when it pages.
 */
export const invalidSkipTake = () =>
  problemDetails({
    title: 'Invalid skip/take',
    detail: 'Skip must be a multiple of take - i.e. skip = 10, take = 5',
    status: 400,
  })

/** A title and its detail in one line; a detail that begins with the title says it already. */
export function saidOnce(title?: string | null, detail?: string | null, between = '. '): string {
  const head = title?.replace(/\.$/, '') ?? ''
  if (!title || !detail) return detail || title || ''
  const repeats = detail.startsWith(head) && !/^\w/.test(detail.slice(head.length))
  return repeats ? detail : `${head}${between}${detail}`
}
