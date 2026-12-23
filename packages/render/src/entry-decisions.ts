/**
 * `onApproved` and `onRejected` (story 745): what runs in the background once someone approves
 * or rejects an entry of a form's type, whichever form it is of, or none. Exported from
 * `components/actions/`, and no action: neither has an address, or a form it may be given to.
 * docs/forms.md, "What runs when an entry is decided".
 */
import type { ActionContext } from '@crombolo/common'
import type { Result } from '@crombolo/core'
import type { TypeDefinition } from './definitions.ts'
import { onlyHanded } from './form-action.ts'
import { originalAction } from './interceptable.ts'
import type { SiteServices } from './site.ts'
import { type StoredAnswer, type StoredEntry, type TypeSaid, typeSaid } from './site-entries.ts'

/** What someone decided of an entry. */
export type EntryDecision = 'approved' | 'rejected'

/** An entry someone has decided, as it is stored: an upload is its address. */
export interface DecidedEntry<Values = Record<string, StoredAnswer>> extends StoredEntry<Values> {
  /** The form's alias, or what the entry was stored under. */
  readonly form: string
}

/** What the function is given beside the entry. */
export interface DecidedContext {
  /** The site's services, as for a visitor nobody has signed in. */
  site(): SiteServices
  /** Aborts when the node is stopping. */
  signal: AbortSignal
  /** The job it runs as: the same id each time it is tried, and which try this is, from 1. */
  job: { readonly id: string; readonly attempt: number }
}

declare const DECIDES: unique symbol

/** A function made by `onApproved` or `onRejected`. */
export interface EntryDecided {
  (form: FormData, context: ActionContext): Promise<Response | Result<unknown>>
  readonly [DECIDES]: true
}

/** On everything a form may be sent to, so that one of these is not. */
export interface NotDecided {
  readonly [DECIDES]?: never
}

interface Made {
  on: EntryDecision
  type: TypeSaid
}
const MADE = Symbol.for('crombolo.entry-decided')

/** Which decision a function runs on, and of which type; undefined for any other function. */
export const decisionOf = (given: unknown): Made | undefined => {
  const original = originalAction(given)
  return typeof original === 'function' ? (original as { [MADE]?: Made })[MADE] : undefined
}

const helperOf = { approved: 'onApproved', rejected: 'onRejected' } as const

/** Said where one is given to a form, or to anything else that takes an action. */
export const noActionSaid = (where: string, { on }: Made): string =>
  `${where} is given a function made by ${helperOf[on]}, which is no action: it runs when an entry is ${on}.`

/** Said to code that calls one itself. */
export const ONLY_DECIDED = 'This runs only when an entry is decided.'

type Run<Values> = (entry: DecidedEntry<Values>, context: DecidedContext) => unknown

function decided(on: EntryDecision, type: unknown, run: unknown): EntryDecided {
  const said = typeSaid(type)
  if (!said)
    throw new TypeError(
      `${helperOf[on]}() is given a form’s type of the site’s own, imported from its file.`,
    )
  if (typeof run !== 'function')
    throw new TypeError(`${helperOf[on]}() is given the function that takes the entry.`)
  const made = onlyHanded(run as Parameters<typeof onlyHanded>[0], ONLY_DECIDED)
  Object.defineProperty(made, MADE, { value: { on, type: said } satisfies Made })
  return made as unknown as EntryDecided
}

/**
 * Runs `run` in the background once an entry of the type is approved, tried five times in all.
 * What it answers or throws with `Outcome` is the reason a failure shows on the entry.
 */
export const onApproved = <Properties>(
  type: TypeDefinition<'form', Properties>,
  run: Run<Properties>,
): EntryDecided => decided('approved', type, run)

/** The same once an entry is rejected. */
export const onRejected = <Properties>(
  type: TypeDefinition<'form', Properties>,
  run: Run<Properties>,
): EntryDecided => decided('rejected', type, run)
