/**
 * Story 767: Main's components with a change under `routes/` tried before it is kept: refused
 * where the site's routes would not serve after it, and served by every node once it is.
 * Story 769: a workspace's, tried with its own files.
 * Story 770: and one under `middleware/`.
 */
import type { FileResult, FileStatus, FileSystemPort } from '@crombolo/api-management/domain'
import { MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'

export interface RouteTrial {
  /** What would stop the site's routes serving were these files changed, by path under `components/`. */
  problems(changes: ReadonlyMap<string, string | null>): Promise<string[]>
  /** Serves what was written, here and on every other node. */
  changed(): Promise<void>
}

const plain = (path: string | null) => (path ?? '').replace(/^\/+|\/+$/g, '')

/** The folders tried, and what a change refused there is answered with. */
const REFUSED = {
  [ROUTES_DIR]: 'RouteRefused',
  [MIDDLEWARE_DIR]: 'MiddlewareRefused',
} as const satisfies Record<string, FileStatus>

/** What a change breaks: what is said of its own files, and what nothing said before it. */
export async function newRouteProblems(
  trial: Pick<RouteTrial, 'problems'>,
  changes: ReadonlyMap<string, string | null>,
): Promise<string[]> {
  const after = await trial.problems(changes)
  if (after.length === 0) return []
  const before = new Set(await trial.problems(new Map()))
  return after.filter(
    (problem) =>
      !before.has(problem) ||
      [...changes.keys()].some((path) => problem.includes(`components/${path}`)),
  )
}

export function routeFilePort(
  port: FileSystemPort,
  trial: RouteTrial,
  top: keyof typeof REFUSED = ROUTES_DIR,
): FileSystemPort {
  const isRoute = (path: string) => path.startsWith(`${top}/`) && /\.(ts|tsx|js|jsx)$/.test(path)
  const tried = async (
    changes: ReadonlyMap<string, string | null>,
    write: () => Promise<FileResult>,
  ): Promise<FileResult> => {
    // What cannot be tried is not saved.
    const problems = await newRouteProblems(trial, changes).catch((error: unknown) => [
      error instanceof Error ? error.message : String(error),
    ])
    if (problems.length > 0) return { ok: false, status: REFUSED[top], detail: problems.join('\n') }
    const result = await write()
    if (result.ok) await trial.changed()
    return result
  }
  return {
    ...port,
    async create(parentPath, name, content, by) {
      const path = [plain(parentPath), name.trim()].filter(Boolean).join('/')
      const write = () => port.create(parentPath, name, content, by)
      return isRoute(path) ? tried(new Map([[path, content]]), write) : write()
    },
    async update(path, content, by) {
      const write = () => port.update(path, content, by)
      return isRoute(plain(path)) ? tried(new Map([[plain(path), content]]), write) : write()
    },
    async rename(path, name, by) {
      const from = plain(path)
      const write = () => port.rename(path, name, by)
      const file = isRoute(from) ? await port.read(path) : undefined
      if (!file) return write()
      const to = [...from.split('/').slice(0, -1), name.trim()].join('/')
      return tried(
        new Map([
          [from, null],
          [to, file.content],
        ]),
        write,
      )
    },
    async delete(path, by) {
      const write = () => port.delete(path, by)
      return isRoute(plain(path)) && (await port.read(path))
        ? tried(new Map([[plain(path), null]]), write)
        : write()
    },
  }
}
