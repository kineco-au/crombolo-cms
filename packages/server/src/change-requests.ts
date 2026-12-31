/**
 * The requests that export, stage, preview or publish a change (story 607), and those that
 * read a media file through before they answer (story 845). Nothing is sent
 * until the job is done, so these alone are let wait longer than the server's idle limit.
 * docs/operations.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

/** Seconds one may go without sending anything: an upper limit, not how long it should take. */
export const CHANGE_REQUEST_IDLE_SECONDS = 30

const waiting = new AsyncLocalStorage<(seconds: number) => void>()

/** Answers a request that may ask for longer than its limit; `extend` sets that, 0 for none. */
export const mayWait = <T>(extend: (seconds: number) => void, answer: () => T): T =>
  waiting.run(extend, answer)

/** Does `work`, which keeps to a limit of its own, without the request it is for being cut off. */
export async function whileNothingIsSent<T>(work: () => Promise<T>): Promise<T> {
  const extend = waiting.getStore()
  extend?.(0)
  try {
    return await work()
  } finally {
    extend?.(CHANGE_REQUEST_IDLE_SECONDS)
  }
}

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

const PUBLIC_UPLOADS = /^(workspaces\/[0-9a-f-]{36}\/public-files|changes\/files\/[0-9a-f]{64})$/i

/** Whether a request carries a public file's bytes, so is held to the size of one (story 1221). Pure. */
export const takesPublicFile = (method: string, pathname: string, root: string): boolean =>
  method === 'PUT' &&
  pathname.startsWith(`${root}/`) &&
  PUBLIC_UPLOADS.test(pathname.slice(root.length + 1))
