/** Whether code runs once its request's answer has gone, as what `after()` was given does (story 772). */

/** Where `@crombolo/render` keeps the mark, as every copy of these modules reads it. */
export const AFTER_ANSWER_KEY = Symbol.for('crombolo.after-answer')

/** Whether the code running now was given to `after()`. */
export function afterAnswer(): boolean {
  const mark = (globalThis as Record<symbol, unknown>)[AFTER_ANSWER_KEY] as
    | { getStore(): unknown }
    | undefined
  return mark?.getStore() === true
}

/** Throws where the answer has gone: `what` would change it. */
export function refuseAfterAnswer(what: string): void {
  if (afterAnswer())
    throw new Error(
      `${what} was called inside after(): the answer has gone, so it can be given no cookie and no header.`,
    )
}
