/** Named points where a test may stop a server or make it wait. On a real site they do nothing. */
export type StopPoint =
  /** A publish, or an undo, has written its files and its rows, and hasn't committed. */
  | 'publish:all-written'
  /** A publish has committed and nothing that follows it has run. */
  | 'publish:committed'
  /** One of a published workspace's held media files is live, and others may not be. */
  | 'publish:media-file-live'
  /** A staging holds its media files, and its transaction hasn't committed. */
  | 'staging:files-held'
  /** A change moved to another workspace is there, and is still in the first. */
  | 'move:copied'
  /** A revert has put the content back and committed, and none of the files, types and words. */
  | 'revert:committed'
  /** One step of what follows a revert's content is done, or is done and noted. */
  | 'revert:step'

let watching: ((point: StopPoint) => void | Promise<void>) | undefined

/** Says the work got as far as `point`. */
export const reached = (point: StopPoint): void | Promise<void> => watching?.(point)

/** Calls `at` as each point is reached, for a test, until what it returns is called. */
export function atStopPoints(at: (point: StopPoint) => void | Promise<void>): () => void {
  watching = at
  return () => {
    watching = undefined
  }
}
