/**
 * Server actions (story 219): a function on the server that a form posts to,
 * or an island calls. Each export of a module under `components/actions/` is
 * one, its id the module's path there and the export's name, `profile.save`
 * (story 644). docs/actions.md, "Server actions".
 */
import { type InterceptedOperation, showIntercepted } from './intercepted.ts'
import type { FieldError, OutcomeStatus, Result } from './result.ts'
import { Outcome, ok } from './result.ts'
import type { RouteContext } from './routes.ts'

/** The folder under `components/` the site's action modules live in (story 644). */
export const ACTIONS_DIR = 'actions'

/** The path an action is posted to: `/crombolo/actions/{id}`. */
export const ACTIONS_PATH = '/crombolo/actions'

/** The anti-forgery header and meta tag `/crombolo/bundle.js` uses, which a call from an island sends too. */
export const ACTION_ANTIFORGERY_HEADER = 'Crombolo-Antiforgery'
const ANTIFORGERY_META = 'crombolo-antiforgery'

/**
 * The signed field naming where a form or an island's call was drawn (story 724): the
 * workspace, and whether it was a preview. Only a workspace's pages and previews carry it.
 */
export const ACTION_PLACE_FIELD = '__place'

/** The signed field naming the form a post came from (story 741), when it drew it and in which language. */
export const ACTION_FORM_FIELD = '__form'
/** Given once for each field to check, by a step going forward: nothing is sent or stored. */
export const ACTION_STEP_FIELD = '__step'
/** Where a form that names no action is sent: no action's id, which always has a dot. */
export const KEEP_ENTRIES_ACTION = 'keep-entries'
/** The `instance` of a form an app drew (story 748): it is on no page, and is sent to the Delivery API alone. */
export const APP_FORM_INSTANCE = 0

/** What a page may hand a form (story 749), and the form its action. */
export type FormValue = string | number | boolean

/** What a form's signed field says of it. */
export interface ActionForm {
  /** The form's alias. */
  form: string
  /** Which of that form on its page it is, from 1; `APP_FORM_INSTANCE` for one an app drew. */
  instance: number
  /** When it was drawn. */
  at: number
  culture: string | null
  /** What the page handed the form, by name; none of it can be read in the field. */
  values?: Readonly<Record<string, FormValue>>
}

/** What an action is given besides the form's data: a route's context, less its params. */
export type ActionContext<Site = unknown, Member = unknown> = Omit<
  RouteContext<Site, Member>,
  'params'
> & {
  /** Story 724: posted from a preview, an editor looking at a draft. */
  preview: boolean
  /** Story 724: the name of the workspace whose page drew the form; undefined in Main. */
  workspace: string | undefined
}

/** An action: the form's data in, a `Response` or a `Result` out. */
export type ServerAction<Site = unknown, Member = unknown> = (
  formData: FormData,
  context: ActionContext<Site, Member>,
) => Response | Result<unknown> | Promise<Response | Result<unknown>>

/** What an action answered, as the page it returned to reads it with `actionState`. */
export interface ActionState<T = unknown> {
  ok: boolean
  /** A success's value. */
  value?: T
  /** An outcome's status. */
  status?: number
  message?: string
  errors?: readonly FieldError[]
  /** What was submitted, so the form can be shown again; passwords and files left out. */
  values?: Record<string, string>
}

type Answer<A> = A extends (...args: never[]) => infer R
  ? Awaited<R> extends Result<infer T, infer S>
    ? Result<T, S>
    : Result<unknown>
  : never

/** An action as an island is given it: called with a form's data, or an object of fields. */
export type ClientAction<A> = (
  input: FormData | Record<string, string | Blob>,
) => Promise<Answer<A>>

/** An action given to an island, typed as the browser sees it, where inference falls short. */
export function clientAction<A extends (...args: never[]) => unknown>(action: A): ClientAction<A> {
  return action as unknown as ClientAction<A>
}

/** An action in an island's props, as the server writes it; `$place` where a workspace or a preview drew it. */
export interface ActionReference {
  $action: string
  $place?: string
}

const isReference = (value: unknown): value is ActionReference => {
  if (typeof value !== 'object' || value === null) return false
  const keys = Object.keys(value)
  const { $action, $place } = value as { $action?: unknown; $place?: unknown }
  return (
    typeof $action === 'string' &&
    (keys.length === 1 || (keys.length === 2 && typeof $place === 'string'))
  )
}

/** The JSON an action answers a browser's call with. */
interface ActionAnswer {
  ok: boolean
  value?: unknown
  status?: OutcomeStatus
  message?: string
  errors?: FieldError[]
  redirect?: string
  /** Story 725: what the call did not perform, off the live site. */
  intercepted?: InterceptedOperation[]
}

/**
 * An island's props with each action rebuilt as a function that posts to it
 * and resolves to its `Result`; a redirect navigates. What the React mount
 * does before rendering, and what an `<Island>` module calls itself.
 */
export function reviveActions<T>(props: T, antiforgery?: () => string | null): T {
  const token =
    antiforgery ??
    (() =>
      globalThis.document
        ?.querySelector(`meta[name="${ANTIFORGERY_META}"]`)
        ?.getAttribute('content') ?? null)
  const revive = (value: unknown): unknown => {
    if (isReference(value)) return callAction(value.$action, token, value.$place)
    if (Array.isArray(value)) return value.map(revive)
    if (typeof value === 'object' && value !== null)
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]))
    return value
  }
  return revive(props) as T
}

function callAction(id: string, token: () => string | null, place: string | undefined) {
  return async (input: FormData | Record<string, string | Blob>): Promise<Result<unknown>> => {
    const body = new FormData()
    if (input instanceof FormData) for (const [name, value] of input) body.append(name, value)
    else for (const [name, value] of Object.entries(input)) body.append(name, value)
    if (place) body.set(ACTION_PLACE_FIELD, place)
    const headers: Record<string, string> = { accept: 'application/json' }
    const antiforgery = token()
    if (antiforgery) headers[ACTION_ANTIFORGERY_HEADER] = antiforgery
    const response = await fetch(`${ACTIONS_PATH}/${encodeURIComponent(id)}`, {
      method: 'POST',
      body,
      headers,
      credentials: 'same-origin',
    })
    const answer = (await response.json()) as ActionAnswer
    if (answer.intercepted?.length) showIntercepted(answer.intercepted)
    if (answer.redirect) {
      globalThis.location?.assign(answer.redirect)
      return Outcome.seeOther(answer.redirect)
    }
    if (answer.ok) return ok(answer.value)
    return Outcome.of((answer.status ?? response.status) as OutcomeStatus, {
      message: answer.message,
      errors: answer.errors ?? [],
    })
  }
}
