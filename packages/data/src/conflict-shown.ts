/** Stories 971 and 999: what a conflict was shown with, so an answer to it is never taken over another. */
import { createHash } from 'node:crypto'

/** Names both sides of a conflict: other ones have another name. Pure. */
export const shownAs = (mine: unknown, theirs: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify([mine ?? null, theirs ?? null]))
    .digest('hex')
    .slice(0, 12)

/** An answer given over a side that has changed since. */
export class AnswerOutdatedError extends Error {
  constructor(
    /** The fields, or the file's path. */
    readonly fields: readonly string[],
  ) {
    super('This was changed again since you looked. Choose again.')
  }
}
