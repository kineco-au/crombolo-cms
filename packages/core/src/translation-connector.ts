/**
 * What a translation service answers (story 600): the one interface a job sent to a service goes
 * through, whether the service answers at once, as machine translation does, or takes days, as a
 * translation agency does. A site names one connector as `translation` in `crombolo.config.ts`.
 * Held to 1.0's compatibility promise: it changes only in a major release. docs/translation.md.
 */

/** What every call is given besides its own arguments. */
export interface TranslationCall {
  /** Cancelled when the caller gives up, or when Crombolo's bound runs out. */
  signal: AbortSignal
}

/** One text to translate. */
export interface TranslationText {
  /** Its id within the order: the answer names each text by it. */
  id: string
  /** `html`: rich text, whose tags are kept as they are and only the words between them translated. */
  kind: 'text' | 'html'
  text: string
  /** Where it is, for a translator: `About us › Title`. Never translated. */
  context: string
}

/** A job as a service is given it: one source language, one target, and its texts. */
export interface TranslationOrder {
  /** Crombolo's id for the job, the same on every try, so a service can tell a repeat. */
  id: string
  /** What the job is called on the site. */
  name: string
  /** The site's culture it is translated from, as the site names it: `en-US`. */
  from: string
  /** The site's culture it is translated into: `de-DE`. */
  to: string
  texts: TranslationText[]
}

/** A text translated, by its id; a text the answer leaves out was not translated. */
export interface TranslatedText {
  id: string
  text: string
}

export interface TranslationResult {
  texts: TranslatedText[]
}

/** An order a slow service has taken, by the id it gave it. */
export interface TranslationSubmitted {
  id: string
}

/** What a slow service says when asked for an order: not yet, or its texts. */
export type TranslationCollected =
  | {
      ready: false
      /** Why, in the service's words, shown as the reason the job waits: "With the translator". */
      says?: string
    }
  | { ready: true; texts: TranslatedText[] }

/**
 * The languages a service translates between, as BCP 47 tags. A site's culture is offered when
 * a tag here is the same, or is the culture's language alone: `de` offers `de-DE` and `de-AT`.
 */
export interface TranslationLanguages {
  /** What it translates from. */
  from: string[]
  /** What it translates into. */
  to: string[]
  /** Where only some pairs are offered: these alone, each from one of `from` into one of `to`. */
  pairs?: Array<{ from: string; to: string }>
}

/**
 * A translation service. It has `translate` when it answers at once, or `submit` and `collect`
 * when it takes longer than a request: Crombolo submits the order once, then collects it on a
 * schedule until it is ready. Either way, Crombolo calls it from a background job, never from a
 * person's request, and puts what comes back into a workspace for review.
 */
export interface TranslationConnector {
  /** The service's name, shown to editors: "DeepL". */
  readonly name: string
  /** How long a call may take before it is given up; a minute when unset. */
  readonly timeoutMs?: number
  /** What it translates between; asked when a job is sent, so a service may keep it a while. */
  languages(call: TranslationCall): Promise<TranslationLanguages>
  /** Translates an order at once. */
  translate?(order: TranslationOrder, call: TranslationCall): Promise<TranslationResult>
  /** Hands an order to a slow service, answering the id it is collected by. */
  submit?(order: TranslationOrder, call: TranslationCall): Promise<TranslationSubmitted>
  /** Asks a slow service for an order it was given, by the id `submit` answered. */
  collect?(id: string, call: TranslationCall): Promise<TranslationCollected>
}

/** A call to the service that failed or ran over: the job waits, says why, and is tried again. */
export class TranslationError extends Error {
  constructor(
    readonly service: string,
    readonly call: string,
    message: string,
    options: { cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause })
    this.name = 'TranslationError'
  }
}

export const TRANSLATION_TIMEOUT_MS = 60_000

const CALLS = ['languages', 'translate', 'submit', 'collect'] as const

/** What is wrong with something named as a translation connector: an empty list when nothing is. */
export function translationConnectorProblems(connector: unknown): string[] {
  if (typeof connector !== 'object' || connector === null) return ['it is not an object']
  const c = connector as Record<string, unknown>
  const problems: string[] = []
  if (typeof c.name !== 'string' || c.name.trim() === '') problems.push('it has no name')
  if (typeof c.languages !== 'function') problems.push('it has no languages()')
  for (const name of ['translate', 'submit', 'collect'])
    if (c[name] !== undefined && typeof c[name] !== 'function')
      problems.push(`its ${name} is not a function`)
  const at = typeof c.translate === 'function'
  const slow = typeof c.submit === 'function' || typeof c.collect === 'function'
  if (at && slow) problems.push('it has both translate() and submit()/collect(): give one way')
  else if (!at && !slow) problems.push('it has neither translate() nor submit() and collect()')
  else if (slow && (typeof c.submit !== 'function' || typeof c.collect !== 'function'))
    problems.push(
      `it has ${typeof c.submit === 'function' ? 'submit() without collect()' : 'collect() without submit()'}`,
    )
  if (c.timeoutMs !== undefined && !(typeof c.timeoutMs === 'number' && c.timeoutMs > 0))
    problems.push('its timeoutMs is not a number of milliseconds')
  return problems
}

const lower = (tag: string) => tag.toLowerCase()

/** The tag in `tags` that offers a site's culture: the same, or its language alone. */
export function offeredTag(tags: readonly string[], culture: string): string | undefined {
  const wanted = lower(culture)
  return (
    tags.find((tag) => lower(tag) === wanted) ??
    tags.find((tag) => lower(tag) === wanted.split('-')[0])
  )
}

/** Whether a service translates from one of the site's cultures into another. */
export function offersPair(languages: TranslationLanguages, from: string, to: string): boolean {
  const source = offeredTag(languages.from, from)
  const target = offeredTag(languages.to, to)
  if (!source || !target) return false
  if (!languages.pairs) return true
  return languages.pairs.some(
    (pair) => lower(pair.from) === lower(source) && lower(pair.to) === lower(target),
  )
}

/**
 * The connector with every call bounded: each runs with a signal that fires when the caller's
 * does or when the connector's time runs out, and settles by then, whether or not the connector
 * honours the signal. A call that throws, rejects or runs over is a `TranslationError`.
 */
export function boundedTranslation(connector: TranslationConnector): TranslationConnector {
  const ms = connector.timeoutMs ?? TRANSLATION_TIMEOUT_MS
  const bound =
    (name: (typeof CALLS)[number]) =>
    (...args: unknown[]): Promise<unknown> => {
      const call = args.at(-1) as Partial<TranslationCall> | undefined
      const signal = AbortSignal.any([
        AbortSignal.timeout(ms),
        ...(call?.signal ? [call.signal] : []),
      ])
      const fail = (message: string, cause?: unknown) =>
        new TranslationError(connector.name, name, message, { cause })
      const stopped = () =>
        call?.signal?.aborted
          ? fail(`${connector.name} was not waited for.`, call.signal.reason)
          : fail(
              `${connector.name} did not answer within ${ms >= 1000 ? `${Math.round(ms / 1000)} seconds` : `${ms} ms`}.`,
            )
      if (signal.aborted) return Promise.reject(stopped())
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(stopped())
        signal.addEventListener('abort', onAbort, { once: true })
        const method = connector[name] as (...a: unknown[]) => Promise<unknown>
        Promise.resolve()
          .then(() => method.apply(connector, [...args.slice(0, -1), { ...call, signal }]))
          .then(
            (value) => (signal.aborted ? reject(stopped()) : resolve(value)),
            (error: unknown) => {
              if (signal.aborted) return reject(stopped())
              reject(
                error instanceof TranslationError
                  ? error
                  : fail(error instanceof Error ? error.message : String(error), error),
              )
            },
          )
          .finally(() => signal.removeEventListener('abort', onAbort))
      })
    }
  const wrapped: Record<string, unknown> = { name: connector.name, timeoutMs: ms }
  for (const name of CALLS) if (typeof connector[name] === 'function') wrapped[name] = bound(name)
  return wrapped as unknown as TranslationConnector
}
