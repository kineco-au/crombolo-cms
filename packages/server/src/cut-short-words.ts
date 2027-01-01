/** Work whose content is in and whose files aren't yet: who finishes it, and the error that says so. */
import { ContentBusyError, classifyContention } from '@crombolo/data'

/** `id`: the folder of the import. */
export const whoFinishes = (here: boolean, id: string): string =>
  here
    ? 'The site will finish it within a minute, or when it next starts.'
    : `Start the server that has the folder .crombolo/transfer/${id}, and it will finish it.`

/** What failed after its content was in: that nothing was changed isn't so, where the lock was lost. */
export const failedAfter = (error: unknown, words: string): unknown =>
  classifyContention(error) === 'heldTooLong'
    ? new ContentBusyError('heldTooLong', undefined, words)
    : error
