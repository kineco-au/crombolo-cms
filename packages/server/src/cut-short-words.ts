/** Work whose content is in and whose files aren't yet: who finishes it, and the error that says so. */
import { ContentBusyError, classifyContention } from '@crombolo/data'

/** `id`: the folder of the import. */
export const whoFinishes = (here: boolean, id: string): string =>
  here
    ? 'The site finishes it within a minute, or when it is next started.'
    : `Start the server that has the folder .crombolo/transfer/${id}, which finishes it.`

/** What failed after its content was in: that nothing was changed isn't so, where the lock was lost. */
export const failedAfter = (error: unknown, words: string): unknown =>
  classifyContention(error) === 'heldTooLong'
    ? new ContentBusyError('heldTooLong', undefined, words)
    : error
