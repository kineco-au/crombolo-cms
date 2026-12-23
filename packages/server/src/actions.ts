/**
 * Server actions (story 219): `POST /crombolo/actions/{id}`, through route
 * handlers' pipeline, so CSRF, the rate limit, the time limit and the signal
 * are theirs. A form post is answered with a 303 back, its result in a signed
 * flash cookie; a call asking for JSON with the result itself.
 * docs/actions.md, "Server actions".
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTION_STEP_FIELD,
  ACTIONS_PATH,
  type ActionContext,
  type ActionState,
  APP_FORM_INSTANCE,
  isOutcome,
  KEEP_ENTRIES_ACTION,
  Ok,
  type Outcome,
  type RouteContext,
  route,
  type ServerAction,
} from '@crombolo/common'
import type { SiteForms } from '@crombolo/core'
import {
  type DecisionFunction,
  type GenerationActions,
  interceptedSoFar,
  loadActions,
  type PostedForm,
  refusesPost,
} from '@crombolo/render'
import {
  type ActionPost,
  entriesOfPost,
  type FormPostDeps,
  type PostEntries,
  runPosted,
  settlingPost,
} from './form-posts.ts'
import { HeldSends, type LetGo } from './held-sends.ts'
import { liveInterceptions } from './intercepted.ts'
import { hmac, sameSignature } from './preview-tokens.ts'
import type { DeclaredRoute } from './routes.ts'
import { readSignedFlash, writeSignedFlash } from './signing.ts'
import { withSiteWrites } from './site-content.ts'
import type { FormEntries } from './site-entries.ts'
import { readActionForm, typedIn } from './site-forms.ts'
import { FormPostRefused } from './workspace-posts.ts'

/** The cookie an action's result returns to the page in. */
export const ACTION_FLASH_COOKIE = 'crombolo-action'

/** The fields an action's form carries for Crombolo, taken out before the action sees them. */
export const RETURN_FIELD = '__return'
export const ANTIFORGERY_FIELD = '__antiforgery'

export const PLACE_FIELD = ACTION_PLACE_FIELD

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
 * the form a component drew it came from (story 741), its signature held to, and `entries`
 * what its entry is kept through (story 742).
 */
export type ActionRun = (
  form: FormData,
  context: ActionContext,
  post: ActionPost | undefined,
  entries: PostEntries,
) => unknown

/** Fields whose values are never sent back to the page: what a password field is called. */
const SECRET_FIELD = /pass(word)?|secret|pin$/i

/** The site's actions, by id and by function: the current generation's (story 644). */
export interface ActionRegistry {
  ids: readonly string[]
  /** The id a function answers at, or undefined for one that is no action of this generation. */
  idOf(action: unknown): string | undefined
  byId(id: string): ServerAction | undefined
  /** What runs on a decision, which is no action (story 745). */
  decisions: readonly DecisionFunction[]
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

/** Where a redirect goes, of an action that answered with a `Response` of its own. */
const movedTo = (response: Response): string | undefined =>
  response.status >= 300 && response.status < 400
    ? (response.headers.get('location') ?? undefined)
    : undefined

const wantsJson = (request: Request) =>
  (request.headers.get('accept') ?? '').includes('application/json')

/** What was submitted, to fill the form again: strings only, secrets left out. */
function submitted(form: FormData): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [name, value] of form)
    if (typeof value === 'string' && !SECRET_FIELD.test(name)) values[name] = value
  return values
}

/** Whether an app drew the form a post came from, and so sends it to the Delivery API (story 748). */
export const fromApp = (post: ActionPost | undefined): boolean =>
  post?.form.instance === APP_FORM_INSTANCE

/** The form a post came from and the step it checks, as its fields say; undefined for any other form's. */
export function postOf(secret: string, form: FormData): ActionPost | undefined {
  const field = form.get(ACTION_FORM_FIELD)
  const place = form.get(PLACE_FIELD)
  const drawn =
    typeof field === 'string'
      ? readActionForm(secret, field, typeof place === 'string' ? place : undefined)
      : undefined
  if (!drawn) return undefined
  const step = form.getAll(ACTION_STEP_FIELD).filter((name) => typeof name === 'string')
  return { form: drawn, ...(step.length > 0 ? { step } : {}) }
}

/**
 * The route each action answers at, through the site's route pipeline: the
 * current generation's, so a post runs the code its page now has (story 644).
 */
export function actionRoutes(
  current: () => ActionRegistry | undefined,
  flashSecret: string,
  secureCookies: boolean,
  /** What a form's post is held to and kept in (story 742). */
  forms: Pick<FormPostDeps, 'cache' | 'uploads' | 'extensionFields'> & {
    /** What the forms of the generation serving now say. */
    current(): SiteForms
    entries: FormEntries
    /** Story 746: sends what an action asked to, once its post stands. */
    letGo: LetGo
  },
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
      const post = postOf(flashSecret, form)
      form.delete(PLACE_FIELD)
      // The honeypot is left for the post's own judgement, which hands the action none of it.
      if (post) for (const field of [ACTION_FORM_FIELD, ACTION_STEP_FIELD]) form.delete(field)
      const app = fromApp(post)
      // A step's check says what is wrong and no more: a page never returns to it as sent.
      if (post?.step || app) json = true
      const from = post && { form: post.form.form, instance: post.form.instance }
      const { params: _, ...rest } = context as RouteContext & Partial<ActionContext>
      // Story 724: where it was posted from, as the server settled it; the live site by default.
      const actionContext = {
        ...rest,
        preview: rest.preview === true,
        workspace: rest.workspace,
      } as ActionContext
      const entries = entriesOfPost(forms.entries)
      const sends = new HeldSends({ form: post !== undefined })
      const settle = settlingPost(entries, sends, forms.letGo)
      const inPost = AsyncLocalStorage.snapshot()
      // Answered already, as the time limit answers: what it kept goes, and it keeps no more.
      const overran = () => {
        if (!request.signal.aborted) void inPost(() => settle(false))
      }
      rest.signal.addEventListener('abort', overran, { once: true })
      let answer: Response | Ok<unknown> | Outcome | unknown
      try {
        // An action may change content (story 298), named for the audit.
        answer = await withSiteWrites(
          {
            via: `action ${id}`,
            source: 'request',
            ...(page ? { sent: { url: new URL(page, request.url).href } } : {}),
          },
          () => sends.within(() => run(form, actionContext, post, entries)),
        )
      } catch (error) {
        if (error instanceof FormPostRefused) return error.outcome as never
        // `redirect()` and `notFound()` throw their outcome, as in a page.
        if (!isOutcome(error)) {
          await settle(false)
          throw error
        }
        answer = error
      } finally {
        rest.signal.removeEventListener('abort', overran)
      }
      await settle(!refusesPost(answer))
      const accepted = entries.accepted()
      const kept = app && accepted ? { entryId: accepted.key } : {}
      const said = accepted?.message === undefined ? {} : { message: accepted.message }
      // Story 725: an island's call is told what was intercepted; a form's page reads its cookie.
      const intercepted = interceptedSoFar()
      const listed = intercepted.length > 0 ? { intercepted: [...intercepted] } : {}
      if (answer instanceof Response) {
        // Followed by an app's `fetch`, a redirect would be read as the answer.
        const redirectTo = app ? movedTo(answer) : undefined
        return redirectTo
          ? Response.json({ ok: true, ...kept, ...said, redirectTo, ...listed })
          : answer
      }
      if (isOutcome(answer)) {
        if (answer.isRedirect)
          return json
            ? Response.json({
                ok: true,
                ...kept,
                ...said,
                [app ? 'redirectTo' : 'redirect']: answer.location,
                ...listed,
              })
            : back(answer.location as string, {
                id,
                state: { ok: true, ...said },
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
      // A form's is answered with no value, which one judged spam would be without (story 742).
      if (from)
        return json
          ? Response.json({ ok: true, ...kept, ...said, ...listed })
          : back(to, { id, state: { ok: true, ...said }, form: from })
      const value = answer instanceof Ok ? answer.value : answer
      return json
        ? Response.json({ ok: true, value, ...listed })
        : back(to, { id, state: { ok: true, value } })
    }
    return {
      route: route(`${ACTIONS_PATH}/${id}`, { POST: handler as never }),
      owner: `the action ${id}`,
    }
  }
  /** An action's route, or the one that keeps the entries of a form that names none (story 742). */
  const declareIn = (
    registry: ActionRegistry,
    id: string,
    said: () => SiteForms,
  ): DeclaredRoute | undefined => {
    const action = registry.byId(id)
    if (!action && id !== KEEP_ENTRIES_ACTION) return undefined
    return declare(id, (form, context, post, entries) =>
      runPosted(
        {
          said: said(),
          cache: forms.cache,
          uploads: forms.uploads,
          entries,
          extensionFields: forms.extensionFields,
        },
        { id, action, form, context, ...(post ? { post } : {}) },
      ),
    )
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
      const routes = declared.get(registry) ?? new Map<string, DeclaredRoute>()
      declared.set(registry, routes)
      const entry = routes.get(id) ?? declareIn(registry, id, forms.current)
      if (entry) routes.set(id, entry)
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
    /** Story 724: the route for an action of a registry other than the node's, with its forms. */
    routeIn: (registry: ActionRegistry, id: string, said: SiteForms): DeclaredRoute | undefined =>
      declareIn(registry, id, () => said),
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
      // One returned to was checked as it was first taken.
      if (byDir.has(generation.dir)) return []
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
