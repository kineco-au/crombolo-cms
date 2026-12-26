/**
 * The requests that export, stage, preview or publish a change (story 607), and those that
 * read a media file through before they answer (story 845). Nothing is sent
 * until the job is done, so these alone are let wait longer than the server's idle limit.
 * docs/operations.md.
 */

/** Seconds one may go without sending anything: an upper limit, not how long it should take. */
export const CHANGE_REQUEST_IDLE_SECONDS = 30

const ID = '[0-9a-f-]{36}'
const JOBS: Record<string, RegExp> = {
  GET: new RegExp(
    `^(changes/(${ID}/bundle|since)|workspaces/${ID}/(change|publish)|media-files/${ID})$`,
    'i',
  ),
  PUT: /^(changes(\/from-site)?|media-import\/file)$/i,
  POST: new RegExp(
    `^(workspaces/(${ID}/)?publish|media-import/file|publishing/[a-z-]+|(content|media)-changes/.+|dictionary-items/import|recycle-bin/empty)$`,
    'i',
  ),
}

/** Whether `pathname` is one of them, below any of the `roots` they are answered at. */
export function movesChange(method: string, pathname: string, roots: readonly string[]): boolean {
  return roots.some(
    (root) =>
      pathname.startsWith(`${root}/`) && JOBS[method]?.test(pathname.slice(root.length + 1)),
  )
}
