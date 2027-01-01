/** Named points where a test may stop a server or make it wait. On a real site they do nothing. */
export type StopPoint =
  /** A publish, or an undo, has written its rows, its files under other names, and hasn't committed. */
  | 'publish:all-written'
  /** Then has, with none of its files in place and its locks held; then one of them is. */
  | 'publish:to-place'
  | 'publish:file-renamed'
  /** A publish has committed, its files are in place, and nothing else that follows it has run. */
  | 'publish:committed'
  /** One of a published workspace's held media files is live, and others may not be. */
  | 'publish:media-file-live'
  /** Packages a publish or an undo changed are to be installed; then those of one folder are, or failed. */
  | 'packages:install'
  | 'packages:folder'
  /** A staging holds its media files, and its transaction hasn't committed. */
  | 'staging:files-held'
  /** A staging into a new workspace, or an undo made in one, has written a part of it. */
  | 'staging:part-written'
  /** A change moved to another workspace is there, and is still in the first. */
  | 'move:copied'
  /** A revert has put the content back and committed, and none of the files, types and words. */
  | 'revert:committed'
  /** One step of what follows a revert's content is done, or is done and noted. */
  | 'revert:step'
  /** A change that moves pages has committed, and the redirects from where they were aren't there. */
  | 'redirects:to-record'
  /** An upload is copied to where it is served from, and nothing saved names it yet. */
  | 'media:placed'
  /** The same, of a File's upload. */
  | 'media:file-placed'
  /** An import has its files staged and its media placed, and its content isn't in. */
  | 'import:staged'
  /** An import's copies have what was changed since they were made, and its content isn't in. */
  | 'import:settled'
  /** An import's content has committed, and none of its files are in place. */
  | 'import:committed'
  /** One step of what follows an import's content is done, or is done and noted. */
  | 'import:step'
  /** A backup is written, and isn't among the others. */
  | 'backup:written'
  /** A restore has noted that it begins, or has put back the database, the files or the media. */
  | 'restore:step'
  /** Who a workspace sent for approval asks is worked out, and nothing of it is written. */
  | 'send:worked-out'
  /** What waits on workflows being turned off is decided, and they are still on. */
  | 'workflows:decided'
  /** A change to pages is written, and hasn't committed. */
  | 'content:written'
  /** A definition saved, moved or deleted in Main, or a language or address setting, is written and noted, and hasn't committed. */
  | 'definitions:written'
  /** Then has, with none of its files in place; then one of them is. */
  | 'definitions:committed'
  | 'definitions:file'
  /** A server that starts has finished what others left, and hasn't read the definitions. */
  | 'start:work-finished'
  /** A sync of the site's files holds its lock, and hasn't read them; then has, and hasn't begun to write. */
  | 'sync:to-read'
  | 'sync:read'
  /** A save of a definition has copied the site's files, and hasn't begun to write. */
  | 'definitions:copied'
  /** A step of an upgrade has run, and hasn't committed; then has, with others to come. */
  | 'upgrade:in-step'
  | 'upgrade:step'
  /** A background job is taken and hasn't begun; then has done its work, and isn't noted as done. */
  | 'job:taken'
  | 'job:done'
  /** The items of a deletion are gone, and their files aren't. */
  | 'media:files-to-delete'
  /** Something in the recycle bin is due to go by itself, and hasn't; what was due before it has. */
  | 'recycle-bin:due'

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
