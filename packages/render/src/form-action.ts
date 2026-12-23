/**
 * `formAction` (story 742): an action that takes a form's entry, checked, in place of what was
 * posted. It runs only for a post of a form that names it, which the server hands over with
 * `handEntry`; called any other way it refuses. `docs/forms.md`, "Sending a form to its action".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ActionContext, FormValue } from '@crombolo/common'
import { type FieldError, isOutcome, Outcome, type Result, type SiteForm } from '@crombolo/core'
import type { PropertiesFor, TypeDefinition } from './definitions.ts'
import type { NotDecided } from './entry-decisions.ts'
import { originalAction } from './interceptable.ts'
import type { RequestMember } from './model.ts'
import type { SiteServices } from './site.ts'
import {
  type OtherTypeKind,
  type StoredAnswer,
  type StoredEntry,
  type TypeSaid,
  typeSaid,
} from './site-entries.ts'

/** What is wrong with an entry: by field, as a list, or words for the whole form. */
export type EntryErrors = string | readonly FieldError[] | Readonly<Record<string, string>>

/** A form's entry as its action is given it: checked, and stored only once it is accepted. */
export interface PostedEntry<Values = Record<string, StoredAnswer>> {
  /** The form's alias. */
  readonly form: string
  /** Each answer as its field's kind; one left empty, or not asked, is not there. An upload is its file's name. */
  readonly values: Values
  /** The files sent, by field. */
  readonly files: Readonly<Record<string, readonly File[]>>
  /** What the page that drew the form handed it, by name (story 749): the site's words, never the visitor's. */
  readonly given: Readonly<Record<string, FormValue | undefined>>
  /**
   * Stores the entry and answers with the form's thank-you, or sends the visitor on. `message` is
   * given to the form's markup as `sent.message`, and to an app that sent it.
   */
  accept(options?: {
    redirectTo?: string
    message?: string
  }): Promise<Result<StoredEntry<Values>, 303 | 403 | 422>>
  /** Answers with what is wrong, for the form to show with what was typed. */
  refuse(errors: EntryErrors): Outcome<422>
}

/** An entry of a form over a member type, which may ask for a password. */
export interface PostedMemberEntry<Values = Record<string, StoredAnswer>>
  extends PostedEntry<Values> {
  /** The password typed, where the form asks for one: never among the values, and never kept. */
  readonly password?: string
}

type Context = ActionContext<SiteServices, RequestMember>
type Answer = Response | Result<unknown> | Promise<Response | Result<unknown>>

declare const FOR: unique symbol
/** A type and its properties' names, exactly: one that only asks more or less is another. */
type Exactly<Type> = 0 extends 1 & Type
  ? // biome-ignore lint/suspicious/noExplicitAny: an action of no type is any form's
    any
  : (type: Type, names: keyof PropertiesFor<Type>) => [Type, keyof PropertiesFor<Type>]

/** An action made by `formAction`: named by a form of the type it is written for, or of any. */
// biome-ignore lint/suspicious/noExplicitAny: one of no type is any form's
export interface FormEntryAction<Type = any> extends NotDecided {
  (form: FormData, context: ActionContext): Promise<Response | Result<unknown>>
  readonly [FOR]?: Exactly<Type>
}

/** What an action keeps of how it was made, on the function for another copy of this module. */
interface Made {
  /** The type it is written for; none for one that serves any form. */
  type?: TypeSaid
}
const MADE = Symbol.for('crombolo.form-action')

const madeBy = (action: unknown): Made | undefined => {
  const original = originalAction(action)
  return typeof original === 'function' ? (original as { [MADE]?: Made })[MADE] : undefined
}

/** Whether an action was made by `formAction`, wrapped in `interceptable` or not. */
export const isFormAction = (action: unknown): boolean => madeBy(action) !== undefined

/** Fails the render that gives a form's action to something other than its form. */
export function onlyItsForm(action: unknown, where: string): void {
  if (isFormAction(action))
    throw new Error(
      `${where} is given an action made by formAction, which runs only for a form of components/forms/ that names it: draw that form.`,
    )
}

interface Handed {
  action: unknown
  entry: object
  taken: boolean
}
/** Kept on `globalThis`, so a site's copy of this module and the server's share one store. */
const KEY = Symbol.for('crombolo.form-entry')
const shared = globalThis as Record<symbol, unknown>
if (!shared[KEY]) shared[KEY] = new AsyncLocalStorage<Handed>()
const handed = shared[KEY] as AsyncLocalStorage<Handed>

/** Said to code that calls a form's action itself, or posts to one with no form. */
export const ONLY_ITS_FORM = 'This action runs only for a post of a form that is sent to it.'

/** Runs a function made to take an entry, by `formAction` or `onApproved`, with that entry, once. */
export function handEntry(action: unknown, entry: object, context: unknown): unknown {
  const run = action as (form: FormData, context: unknown) => unknown
  return handed.run({ action: originalAction(action), entry, taken: false }, () =>
    run(new FormData(), context),
  )
}

/** What makes such a function of the site's own: it runs only as `handEntry` calls it. */
export function onlyHanded<Entry>(
  run: (entry: Entry, context: unknown) => unknown,
  refusal: string,
): (form: FormData, context: unknown) => Promise<unknown> {
  const action = async (_form: FormData, context: unknown) => {
    const post = handed.getStore()
    if (post?.action !== action || post.taken) return Outcome.forbidden(refusal)
    post.taken = true
    return run(post.entry as Entry, context)
  }
  Object.defineProperty(action, 'name', { value: run.name })
  return action
}

/** An answer to a property editors use as well, as a visitor gives it. */
type AnswerTo<Value> =
  NonNullable<Value> extends string
    ? string
    : NonNullable<Value> extends number
      ? number
      : NonNullable<Value> extends boolean
        ? boolean
        : StoredAnswer

/** What a form over a type editors also use may ask, any of which it may leave out. */
type AnswersOver<Kind, Properties> = {
  readonly [Field in Exclude<keyof Properties, 'password'>]?: AnswerTo<Properties[Field]>
} & (Kind extends 'member'
  ? { readonly name?: string; readonly email?: string; readonly username?: string }
  : unknown)

type Run<Entry> = (entry: Entry, context: Context) => Answer

/** An action for a form of this type, given its entry checked and typed. */
export function formEntryAction<Properties>(
  type: TypeDefinition<'form', Properties>,
  run: Run<PostedEntry<Properties>>,
): FormEntryAction<TypeDefinition<'form', Properties>>
/** The same for a form over a member type, which may ask for a password. */
export function formEntryAction<Properties>(
  type: TypeDefinition<'member', Properties>,
  run: Run<PostedMemberEntry<AnswersOver<'member', Properties>>>,
): FormEntryAction<TypeDefinition<'member', Properties>>
/** The same for a form over a page or block type. */
export function formEntryAction<Kind extends OtherTypeKind, Properties>(
  type: TypeDefinition<Kind, Properties>,
  run: Run<PostedEntry<AnswersOver<Kind, Properties>>>,
): FormEntryAction<TypeDefinition<Kind, Properties>>
/** An action any form may be sent to, its entry's values loosely typed. */
export function formEntryAction(run: Run<PostedMemberEntry>): FormEntryAction
export function formEntryAction(...given: unknown[]): unknown {
  const run = given.at(-1)
  const type = given.length > 1 ? typeSaid(given[0]) : undefined
  if (typeof run !== 'function')
    throw new TypeError('formAction() is given the function that takes the entry.')
  if (given.length > 1 && !type)
    throw new TypeError('formAction() is given a type of the site’s own, imported from its file.')
  const action = onlyHanded(run as Parameters<typeof onlyHanded>[0], ONLY_ITS_FORM)
  Object.defineProperty(action, MADE, { value: { ...(type ? { type } : {}) } satisfies Made })
  return action
}

/** Whether what a definition says of itself is what a form's type says. */
function isOf(type: SiteForm['type'], said: TypeSaid): boolean {
  const { key, properties } = type.said
  if (said.key !== undefined || key !== undefined)
    return said.key?.toLowerCase() === key?.toLowerCase()
  if (said.name !== type.name) return false
  // A member type's file is not among the views, and may have changed since they were loaded.
  return type.kind === 'member' || said.properties.join() === properties.join()
}

/** Why a form cannot be sent to its action: one written for a type that is not the form's. */
export function formActionProblem(form: SiteForm, action: unknown): string | undefined {
  const type = madeBy(action)?.type
  return !type || isOf(form.type, type)
    ? undefined
    : `The form "${form.name}" is over "${form.type.name}", and its action is written for "${type.name}".`
}

/** What `entry.refuse` answers. Pure. */
export function refusalOf(errors: EntryErrors): Outcome<422> {
  if (typeof errors === 'string') return Outcome.unprocessableContent([], errors)
  const list = Array.isArray(errors)
    ? (errors as FieldError[]).map(({ field, message }) => ({ field, message: String(message) }))
    : Object.entries(errors as Record<string, string>).map(([field, message]) => ({
        field,
        message: String(message),
      }))
  return Outcome.unprocessableContent(list)
}

/** Whether what an action answered refuses what it was sent: its entry is not kept. */
export const refusesPost = (answer: unknown): boolean =>
  answer instanceof Response
    ? answer.status >= 400
    : isOutcome(answer) && !(answer as Outcome).isRedirect
