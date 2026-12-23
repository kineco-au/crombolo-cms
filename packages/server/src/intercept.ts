/**
 * Story 728: an action tried from a test or the command line, as Main's preview would run it:
 * everything it wraps is intercepted, whatever its rule says, and whatever it writes through
 * `site()`, wrapped or not, is kept in a store held in memory. docs/actions.md, "Trying an
 * action".
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  ACTIONS_DIR,
  type ActionContext,
  type FormValue,
  type InterceptedOperation,
  isOutcome,
  refuseAfterAnswer,
  type ServerAction,
} from '@crombolo/common'
import {
  normaliseUuid,
  Outcome,
  type SiteForm,
  type SiteForms,
  withFieldWords,
} from '@crombolo/core'
import { type Db, type HeldScratch, MemberRepository } from '@crombolo/data'
import {
  type DecidedContext,
  decisionOf,
  handEntry,
  interceptionScope,
  isFormAction,
  type RequestMember,
  refusesPost,
  requestScope,
  type SiteCommerce,
  type SiteMembers,
  type SiteServices,
  triedScope,
} from '@crombolo/render'
import { Afters, askingAfter } from './after.ts'
import { decidedEntry, type EntryDecisions } from './entry-decisions.ts'
import { askable, extensionErrors, NOT_OFFERED } from './extension-fields.ts'
import { entriesOfPost, type FormPostDeps, runPosted, settlingPost } from './form-posts.ts'
import { HeldSends } from './held-sends.ts'
import { requestCookies } from './middleware.ts'
import type { Scratch } from './scratch.ts'
import type { ScratchPorts } from './scratch-own.ts'
import { withSiteWrites } from './site-content.ts'
import { checkSent, type FormEntries } from './site-entries.ts'
import type { ScratchMember } from './site-members.ts'

/** What a tried action wrote through `site()`, plain enough to keep as JSON for the next step. */
export type ScratchStore = HeldScratch

export interface InterceptOptions {
  /** The store of an earlier step, which this one reads and adds to; a new one without. */
  scratch?: ScratchStore
  /** The form it is sent from, by alias, where a form's action has several (story 742). */
  form?: string
  /** What the page hands that form, by name (story 749): `entry.given`. */
  given?: Readonly<Record<string, FormValue>>
  /** Who is signed in, by key, e-mail or sign-in name: a member of the store's, or the site's. */
  member?: string
}

export interface InterceptedRun<R = unknown> {
  /** What the action answered, a `redirect()` or `notFound()` it threw included. */
  result: R
  /** What was intercepted, in order. */
  intercepted: InterceptedOperation[]
  scratch: ScratchStore
}

// biome-ignore lint/suspicious/noExplicitAny: an action of any form, any context
export type TriedAction = (formData: FormData, context: any) => unknown

/** An action asked for what cannot be tried without storing or sending it. */
export class NotTriedError extends Error {}

export const CART_NOT_TRIED =
  'It changes the cart, which only the shop can do: try it in a preview.'
export const MEMBERS_NOT_TRIED =
  "It changes a member, and this site's members are on another site: try it on a test site."

export interface InterceptDeps {
  db: Db
  scratch: Pick<Scratch, 'against'>
  /** Story 733: what `whenIntercepted` is handed, over the store the action is tried against. */
  ports: ScratchPorts
  siteFor(member: RequestMember | undefined): () => SiteServices
  /** Whether another site holds the members, whose writes go there and not to a store. */
  membersElsewhere: boolean
  /** How long what it gives `after()` may run. */
  afterTimeoutMs: number
  /** Story 742: what a form's action is tried through, as its post would be. */
  forms: Pick<FormPostDeps, 'cache' | 'extensionFields'> & {
    said(): SiteForms
    entries: FormEntries
    /** Where a test imports the site's actions from. */
    componentsDir: string
    /** Story 745: the type of an entry a decision's function is tried with. */
    decisions: Pick<EntryDecisions, 'typeSaid'>
  }
}

/** The function an action's id names, from the site's own files, as a test imports it. */
async function actionInFiles(componentsDir: string, id: string): Promise<unknown> {
  const [module, name] = id.split('.') as [string, string]
  for (const extension of ['ts', 'tsx', 'js', 'jsx']) {
    const file = join(componentsDir, ACTIONS_DIR, `${module}.${extension}`)
    if (existsSync(file))
      return ((await import(pathToFileURL(file).href)) as Record<string, unknown>)[name]
  }
  return undefined
}

/** Runs an action as it is tried: nothing it wraps, or writes through `site()`, is real. */
export function createIntercept(deps: InterceptDeps) {
  const afters = new Afters({ timeoutMs: deps.afterTimeoutMs, limit: 0, letGo: async () => {} })
  const memberNamed = async (
    named: string,
    store: ScratchStore,
  ): Promise<RequestMember | undefined> => {
    const asked = named.trim().toLowerCase()
    const held = store.records.find(
      (r) => r.kind === 'member' && [r.key, r.email, r.username].includes(asked),
    )
    if (held) {
      const { deleted, name, username, email, groups } = held.data as ScratchMember
      return deleted ? undefined : { key: held.key, name, username, email, roles: groups }
    }
    const members = new MemberRepository(deps.db)
    const found =
      (/^[0-9a-f-]{36}$/.test(asked) ? await members.byKey(normaliseUuid(asked)) : undefined) ??
      (await members.byEmail(asked)) ??
      (await members.byUsername(named.trim()))
    return (
      found && {
        key: found.key,
        name: found.name,
        username: found.username,
        email: found.email,
        roles: found.roles,
      }
    )
  }

  /** The form an action is tried as sent from: the one named, else the only one that names it. */
  const formOf = async (
    name: string,
    action: TriedAction,
    alias: string | undefined,
  ): Promise<SiteForm> => {
    const its: SiteForm[] = []
    for (const form of deps.forms.said().forms)
      if (
        form.action !== undefined &&
        (form.action === name ||
          (await actionInFiles(deps.forms.componentsDir, form.action)) === action)
      )
        its.push(form)
    const form = alias === undefined ? its[0] : its.find((one) => one.alias === alias)
    if (!form)
      throw new NotTriedError(
        alias === undefined
          ? `No form is sent to ${name}, which runs only for a form's post.`
          : `The form "${alias}" is not sent to ${name}.`,
      )
    if (alias === undefined && its.length > 1)
      throw new NotTriedError(
        `${its.map((one) => one.alias).join(' and ')} are sent to ${name}: say which form.`,
      )
    return form
  }

  return async function intercept(
    name: string,
    action: TriedAction,
    form: FormData,
    options: InterceptOptions = {},
  ): Promise<InterceptedRun> {
    const scratch: ScratchStore = options.scratch ?? { records: [] }
    const member = options.member ? await memberNamed(options.member, scratch) : undefined
    if (options.member && !member)
      throw new NotTriedError(`There is no member "${options.member}".`)
    let refused: NotTriedError | undefined
    const refuse = (why: string) => async (): Promise<never> => {
      refused = new NotTriedError(why)
      throw refused
    }
    const real = deps.siteFor(member)()
    const site = triedServices(real, refuse, deps.membersElsewhere)
    const request = new Request('http://localhost/')
    const context: ActionContext<SiteServices, RequestMember> = {
      url: new URL(request.url),
      cookies: requestCookies(request),
      setCookie: () => refuseAfterAnswer('setCookie()'),
      site: () => site,
      member: async () => member,
      signal: new AbortController().signal,
      preview: true,
      workspace: undefined,
    }
    const { given } = options
    const decision = decisionOf(action)
    if (decision && given)
      throw new NotTriedError(`"${name}" runs once an entry is decided, and is handed no values.`)
    const its =
      isFormAction(action) || ((options.form !== undefined || given) && !decision)
        ? await formOf(name, action, options.form)
        : undefined
    const unlisted = Object.keys(given ?? {}).find((name) => !its?.values?.includes(name))
    if (unlisted !== undefined)
      throw new NotTriedError(`The form "${its?.alias}" lists no value "${unlisted}".`)
    const entries = entriesOfPost(deps.forms.entries)
    const sends = new HeldSends()
    const settle = settlingPost(entries, sends, async () => {})
    /** Story 745: what runs on a decision, with an entry of the answers, as if it were stored. */
    const decided = async (type: NonNullable<ReturnType<typeof decisionOf>>['type']) => {
      const found = deps.forms.decisions.typeSaid(type, options.form)
      if (!found)
        throw new NotTriedError(
          options.form === undefined
            ? `"${type.name}" is no form's type of this site.`
            : `The form "${options.form}" is not over "${type.name}".`,
        )
      const { word } = await deps.forms.cache.fieldTools()
      const { extensionFields } = deps.forms
      const fields = await askable(extensionFields, withFieldWords(found.fields, word))
      if (!fields) return Outcome.unprocessableContent([], NOT_OFFERED)
      const checked = checkSent(fields, { answers: [...form.entries()], from: 'form' })
      const { values } = checked
      const errors = [
        ...checked.errors,
        ...(await extensionErrors(extensionFields, fields, checked)),
      ]
      if (errors.length > 0) return Outcome.unprocessableContent(errors)
      const key = crypto.randomUUID()
      const its = { key, form: found.form, formName: found.formName }
      const entry = decidedEntry({ ...its, submittedAt: new Date().toISOString() }, fields, values)
      const given: DecidedContext = {
        site: () => site,
        signal: context.signal,
        job: { id: crypto.randomUUID(), attempt: 1 },
      }
      return handEntry(action, entry, given)
    }
    /** A form's is checked as its post would be, drawn long enough ago to be no robot's. */
    const posted = async () => {
      if (decision) return decided(decision.type)
      if (!its?.action) return action(form, context)
      return runPosted(
        {
          said: deps.forms.said(),
          cache: deps.forms.cache,
          entries,
          extensionFields: deps.forms.extensionFields,
        },
        {
          id: its.action,
          action: action as ServerAction,
          form,
          context,
          post: {
            form: {
              form: its.alias,
              instance: 1,
              at: 0,
              culture: null,
              ...(given ? { values: given } : {}),
            },
          },
        },
      )
    }
    const intercepted: InterceptedOperation[] = []
    /** Settled as its post would be, at its place, where what it asked to send is listed. */
    const settled = async () => {
      let stands = false
      try {
        const answer = await sends.within(() => triedScope(posted))
        stands = !refusesPost(answer)
        return answer
      } catch (error) {
        stands = isOutcome(error) && error.isRedirect
        throw error
      } finally {
        await settle(stands)
      }
    }
    const run = () =>
      interceptionScope(
        {
          place: { preview: true, workspace: undefined },
          intercepted,
          always: true,
          scratch: deps.ports(),
        },
        () =>
          requestScope(
            { headers: request.headers, host: 'localhost' },
            () => site,
            // A decision runs as a job of the site's, so its members are the API user's.
            () =>
              withSiteWrites(
                { via: `action ${name}`, source: decision ? 'job' : 'request' },
                settled,
              ),
          ),
      )
    let result: unknown
    try {
      // A decision runs as a job, which answers nobody.
      result = await deps.scratch.against(scratch, () =>
        decision ? run() : afters.tried({ method: 'POST', path: name }, () => askingAfter(run)),
      )
    } catch (error) {
      // `redirect()` and `notFound()` throw their outcome, as in a post.
      if (!refused && !isOutcome(error)) throw error
      result = error
    }
    if (refused) throw refused
    return { result, intercepted, scratch }
  }
}

export type Intercept = ReturnType<typeof createIntercept>

/** The site's services with what no store can hold refused: the shop's carts, members elsewhere. */
function triedServices(
  real: SiteServices,
  refuse: (why: string) => () => Promise<never>,
  membersElsewhere: boolean,
): SiteServices {
  const instead = <T extends object>(of: T, names: readonly (keyof T)[], why: string): T =>
    new Proxy(of, {
      get: (target, name) =>
        names.includes(name as keyof T) ? refuse(why) : Reflect.get(target, name),
    })
  const { carts } = real.commerce
  return {
    ...real,
    commerce: carts
      ? new Proxy(real.commerce, {
          get: (target, name: keyof SiteCommerce) =>
            name === 'carts'
              ? instead(carts, ['create', 'add', 'update', 'remove', 'discount'], CART_NOT_TRIED)
              : Reflect.get(target, name),
        })
      : real.commerce,
    members: membersElsewhere
      ? instead<SiteMembers>(
          real.members,
          ['update', 'addToGroups', 'removeFromGroups', 'delete'],
          MEMBERS_NOT_TRIED,
        )
      : real.members,
  }
}
