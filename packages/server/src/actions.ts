/**
 * Server actions (story 219): `POST /crombolo/actions/{id}`, through route
 * handlers' pipeline, so CSRF, the rate limit, the time limit and the signal
 * are theirs. A form post is answered with a 303 back, its result in a signed
 * flash cookie; a call asking for JSON with the result itself.
 * docs/actions.md, "Server actions".
 */

import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTION_STEP_FIELD,
  ACTIONS_PATH,
  type ActionContext,
  type ActionState,
  isOutcome,
  Ok,
  type Outcome,
  type RouteContext,
  route,
  type ServerAction,
} from '@crombolo/common'
import { FORM_HONEYPOT_FIELD } from '@crombolo/core'
import {
  type GenerationActions,
  interceptedSoFar,
  loadActions,
  type PostedForm,
} from '@crombolo/render'
import { readSignedFlash, writeSignedFlash } from './form-submit.ts'
import { liveInterceptions } from './intercepted.ts'
import { hmac, sameSignature } from './preview-tokens.ts'
import type { DeclaredRoute } from './routes.ts'
import { withSiteWrites } from './site-content.ts'
import { type ActionPost, answersIn, readActionForm } from './site-forms.ts'

/** The cookie an action's result returns to the page in. */
export const ACTION_FLASH_COOKIE = 'crombolo-action'

/** The fields an action's form carries for Crombolo, taken out before the action sees them. */
export const RETURN_FIELD = '__return'
export const ANTIFORGERY_FIELD = '__antiforgery'

export const PLACE_FIELD = ACTION_PLACE_FIELD

/** What a form a component drew carries beside its answers. */
const FORM_FIELDS = [ACTION_FORM_FIELD, ACTION_STEP_FIELD, FORM_HONEYPOT_FIELD]

/**
 * Where a form or an island's call was drawn (story 724): a workspace's key, or none for
 * Main, and whether it was a preview.
 */
export interface ActionPlace {
  workspace?: string
  preview: boolean
}

const placeKey = (secret: string) => hmac(secret, 'crombolo/action-place')

/** The signed field a workspace's or a preview's action forms carry. */
export function signActionPlace(secret: string, place: ActionPlace): string {
  const payload = Buffer.from(
    JSON.stringify({ w: place.workspace ?? null, p: place.preview }),
  ).toString('base64url')
  return `${payload}.${hmac(placeKey(secret), payload)}`
}

/** The place a field signed here names; undefined for one that does not verify. */
export function readActionPlace(secret: string, value: string): ActionPlace | undefined {
  const [payload, signature, ...rest] = value.split('.')
  if (!payload || !signature || rest.length > 0) return undefined
  if (!sameSignature(hmac(placeKey(secret), payload), signature)) return undefined
  try {
    const { w, p } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      w?: unknown
      p?: unknown
    }
    if ((w !== null && typeof w !== 'string') || typeof p !== 'boolean') return undefined
    return { ...(w ? { workspace: w } : {}), preview: p }
  } catch {
    return undefined
  }
}

/**
 * Runs an action, wherever it is: here, or in a workspace's process (story 724). `post` is
 * the form a component drew it came from (story 741), its signature held to.
 */
export type ActionRun = (form: FormData, context: ActionContext, post?: ActionPost) => unknown

/** Fields whose values are never sent back to the page: what a password field is called. */
const SECRET_FIELD = /pass(word)?|secret|pin$/i

/** The site's actions, by id and by function: the current generation's (story 644). */
export interface ActionRegistry {
  ids: readonly string[]
  /** The id a function answers at, or undefined for one that is no action of this generation. */
  idOf(action: unknown): string | undefined
  byId(id: string): ServerAction | undefined
}

/** A flash: which action answered, and what. */
export interface ActionFlash {
  id: string
  state: ActionState
  /** Which form of the page was sent, and what was typed (story 741); never a password. */
  form?: PostedForm
}

/** Where an action's form returns: a path on this site, else the home page. */
export function returnPath(value: FormDataEntryValue | null): string {
  if (typeof value !== 'string') return '/'
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'
  return value
}

/** The page of this site an island's call was made from, which carries no field to say so. */
function refererPath(request: Request): string | undefined {
  const referer = request.headers.get('referer')
  if (!referer || !URL.canParse(referer)) return undefined
  const from = new URL(referer)
  return from.host === new URL(request.url).host ? `${from.pathname}${from.search}` : undefined
}

const wantsJson = (request: Request) =>
  (request.headers.get('accept') ?? '').includes('application/json')

/** What was submitted, to fill the form again: strings only, secrets left out. */
function submitted(form: FormData): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [name, value] of form)
    if (typeof value === 'string' && !SECRET_FIELD.test(name)) values[name] = value
  return values
}

/** The form a post came from and the step it checks, as its fields say; undefined for any other form's. */
export function postOf(secret: string, form: FormData): ActionPost | undefined {
  const field = form.get(ACTION_FORM_FIELD)
  const drawn = typeof field === 'string' ? readActionForm(secret, field) : undefined
  if (!drawn) return undefined
  const step = form.getAll(ACTION_STEP_FIELD).filter((name) => typeof name === 'string')
  return { form: drawn, ...(step.length > 0 ? { step } : {}) }
}

/** What a form shows again after a refusal: every answer but a password, and no files. */
function typedIn(form: FormData): PostedForm['values'] {
  const strings = new FormData()
  for (const [name, value] of form)
    if (typeof value === 'string' && name !== 'password') strings.append(name, value)
  return answersIn(strings).answers
}

/**
 * The route each action answers at, through the site's route pipeline: the
 * current generation's, so a post runs the code its page now has (story 644).
 */
export function actionRoutes(
  current: () => ActionRegistry | undefined,
  flashSecret: string,
  secureCookies: boolean,
) {
  const untyped = ({ form }: ActionFlash) => (form ? { form: { ...form, values: {} } } : {})
  const flashCookie = (flash: ActionFlash) => {
    const value = writeSignedFlash(flashSecret, flash, [
      { state: { ...flash.state, values: {} }, ...untyped(flash) },
      { state: { ...flash.state, values: {}, value: undefined }, ...untyped(flash) },
    ])
    return `${ACTION_FLASH_COOKIE}=${value}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secureCookies ? '; Secure' : ''}`
  }
  const back = (location: string, flash: ActionFlash) =>
    new Response(null, {
      status: 303,
      headers: { location, 'set-cookie': flashCookie(flash), 'cache-control': 'no-store' },
    })

  const declare = (id: string, run: ActionRun): DeclaredRoute => {
    const handler = async (request: Request, context: RouteContext): Promise<Response> => {
      let json = wantsJson(request)
      const form = await request.formData().catch(() => undefined)
      if (!form)
        return Response.json(
          { ok: false, status: 400, message: 'An action is posted as a form.' },
          { status: 400 },
        )
      const to = returnPath(form.get(RETURN_FIELD))
      const page = form.has(RETURN_FIELD) ? to : refererPath(request)
      form.delete(RETURN_FIELD)
      form.delete(ANTIFORGERY_FIELD)
      form.delete(PLACE_FIELD)
      const post = postOf(flashSecret, form)
      if (post) for (const field of FORM_FIELDS) form.delete(field)
      // A step's check says what is wrong and no more: a page never returns to it as sent.
      if (post?.step) json = true
      const from = post && { form: post.form.form, instance: post.form.instance }
      const { params: _, ...rest } = context as RouteContext & Partial<ActionContext>
      // Story 724: where it was posted from, as the server settled it; the live site by default.
      const actionContext = {
        ...rest,
        preview: rest.preview === true,
        workspace: rest.workspace,
      } as ActionContext
      let answer: Response | Ok<unknown> | Outcome | unknown
      try {
        // An action may change content (story 298), named for the audit.
        answer = await withSiteWrites(
          {
            via: `action ${id}`,
            source: 'request',
            ...(page ? { sent: { url: new URL(page, request.url).href } } : {}),
          },
          () => run(form, actionContext, post),
        )
      } catch (error) {
        // `redirect()` and `notFound()` throw their outcome, as in a page.
        if (!isOutcome(error)) throw error
        answer = error
      }
      if (answer instanceof Response) return answer
      // Story 725: an island's call is told what was intercepted; a form's page reads its cookie.
      const intercepted = interceptedSoFar()
      const listed = intercepted.length > 0 ? { intercepted: [...intercepted] } : {}
      if (isOutcome(answer)) {
        if (answer.isRedirect)
          return json
            ? Response.json({ ok: true, redirect: answer.location, ...listed })
            : back(answer.location as string, {
                id,
                state: { ok: true },
                ...(from && { form: from }),
              })
        const state: ActionState = {
          ok: false,
          status: answer.status,
          message: answer.message,
          errors: answer.errors,
          ...(from ? {} : { values: submitted(form) }),
        }
        return json
          ? Response.json(
              {
                ok: false,
                status: answer.status,
                message: answer.message,
                errors: answer.errors,
                ...listed,
              },
              { status: answer.status },
            )
          : back(to, { id, state, ...(from && { form: { ...from, values: typedIn(form) } }) })
      }
      const value = answer instanceof Ok ? answer.value : answer
      return json
        ? Response.json({ ok: true, value, ...listed })
        : back(to, { id, state: { ok: true, value }, ...(from && { form: from }) })
    }
    return {
      route: route(`${ACTIONS_PATH}/${id}`, { POST: handler as never }),
      owner: `the action ${id}`,
    }
  }
  // Each generation's routes made once, and dropped with it.
  const declared = new WeakMap<ActionRegistry, Map<string, DeclaredRoute>>()

  return {
    /** The action a path names, or undefined when it names none. */
    match(pathname: string): DeclaredRoute | undefined {
      if (!pathname.startsWith(`${ACTIONS_PATH}/`)) return undefined
      const registry = current()
      if (!registry) return undefined
      let id: string
      try {
        id = decodeURIComponent(pathname.slice(ACTIONS_PATH.length + 1))
      } catch {
        return undefined
      }
      const action = registry.byId(id)
      if (!action) return undefined
      const routes = declared.get(registry) ?? new Map<string, DeclaredRoute>()
      declared.set(registry, routes)
      const entry = routes.get(id) ?? declare(id, (form, context) => action(form, context))
      routes.set(id, entry)
      return entry
    },
    /** The id a path names, or undefined when it names none. */
    idOf(pathname: string): string | undefined {
      if (!pathname.startsWith(`${ACTIONS_PATH}/`)) return undefined
      try {
        return decodeURIComponent(pathname.slice(ACTIONS_PATH.length + 1))
      } catch {
        return undefined
      }
    },
    /** Story 724: the route for an action run elsewhere, answered as any other. */
    routeFor: (id: string, run: ActionRun): DeclaredRoute => declare(id, run),
    /** Story 724: the route for an action of a registry other than the node's. */
    routeIn(registry: ActionRegistry, id: string): DeclaredRoute | undefined {
      const action = registry.byId(id)
      return action ? declare(id, (form, context) => action(form, context)) : undefined
    },
    /** The flash a page returned to holds, when its signature holds and it is fresh. */
    readFlash(cookie: string | undefined): ActionFlash | undefined {
      return readSignedFlash<ActionFlash>(flashSecret, cookie)
    },
  }
}

/**
 * Each generation's actions (story 644), loaded as its views are taken: a
 * generation whose actions cannot serve is refused, and a retired one's modules
 * are given the chance to stop what they started.
 */
export function actionGenerations(options: {
  warn: (message: string) => void
  error: (message: string) => void
  /** Story 727: the config's rule for where to intercept, asked with each action's. */
  siteRule?: unknown
}) {
  const byDir = new Map<string, GenerationActions>()
  const warned = new Set<string>()
  return {
    /** The views snapshot's check: what stops this generation's actions serving. */
    async check(generation: { dir: string }): Promise<string[]> {
      const loaded = await loadActions(generation.dir)
      for (const warning of loaded.warnings)
        if (!warned.has(warning)) {
          warned.add(warning)
          options.warn(warning)
        }
      if (loaded.problems.length > 0) return loaded.problems
      // Story 727: asked again with each generation, as what an action is told may have changed.
      for (const warning of liveInterceptions(options.siteRule, loaded).warnings)
        options.warn(warning)
      byDir.set(generation.dir, loaded)
      return []
    },
    /** The actions of the generation in this directory. */
    of(dir: string | undefined): ActionRegistry | undefined {
      return dir === undefined ? undefined : byDir.get(dir)
    },
    /** Calls `dispose()` of each module of a generation no longer served. */
    async retire(dir: string): Promise<void> {
      await byDir.get(dir)?.dispose(options.error)
    },
  }
}

export type ActionGenerations = ReturnType<typeof actionGenerations>
