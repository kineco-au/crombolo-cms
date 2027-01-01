/** Story 1283: what of a site's components was broken before a publish, and what the publish breaks. */
import { mayChangeArea, type Principal } from '@crombolo/api-management/domain'
import { ACTIONS_DIR, MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import type { ComponentProblem } from './components.ts'

export interface BrokenBefore {
  /** What the publish breaks, or leaves broken in a file it writes. */
  stops: ComponentProblem[]
  /** What was broken in files it doesn't write. */
  before: ComponentProblem[]
}

/** A problem's file, without the line it is on. */
const fileOf = ({ file }: ComponentProblem): string => file.replace(/:\d.*$/, '')

/**
 * Which of the problems `after` a publish are its own. A file it doesn't write may have as many
 * as it had, in other words too, as what it imports may have changed; any more are the publish's.
 */
export function brokenBefore(
  after: readonly ComponentProblem[],
  before: readonly ComponentProblem[],
  written: ReadonlySet<string>,
): BrokenBefore {
  const had = new Map<string, string[]>()
  for (const problem of before) {
    const file = fileOf(problem)
    if (!written.has(file)) had.set(file, [...(had.get(file) ?? []), problem.message])
  }
  const same = new Set<ComponentProblem>()
  for (const problem of after) {
    const words = had.get(fileOf(problem)) ?? []
    const at = words.indexOf(problem.message)
    if (at < 0) continue
    words.splice(at, 1)
    same.add(problem)
  }
  const out: BrokenBefore = { stops: [], before: [] }
  for (const problem of after) {
    const known = same.has(problem) || had.get(fileOf(problem))?.shift() !== undefined
    out[known ? 'before' : 'stops'].push(problem)
  }
  return out
}

/** What a publish says of them. */
export const brokenBeforeWords = (problems: readonly ComponentProblem[]): string[] =>
  problems.map((p) => `${p.file} was broken before this was published: ${p.message}`)

/**
 * Why a publish that writes these files of code is refused: the live site takes none of its
 * components anew while an action, a route or middleware is broken, so only the rest would go live.
 */
export function heldBackWords(
  before: readonly ComponentProblem[],
  code: readonly string[],
  /** Whether the site runs the middleware kept in its files. */
  middleware: boolean,
): string[] {
  if (code.length === 0) return []
  const holding = [ACTIONS_DIR, ROUTES_DIR, ...(middleware ? [MIDDLEWARE_DIR] : [])]
  return before
    .filter(({ file }) => holding.some((dir) => `${file}/`.startsWith(`components/${dir}/`)))
    .map(
      ({ file, message }) =>
        `${file} is broken, so no code can be published until it's fixed: ${message}`,
    )
}

/** The same, with how to go on for who can fix the file in the workspace they publish. */
export const heldBackTold = (held: readonly string[] = [], fixes: boolean): string[] =>
  held.map((said) => (fixes ? `${said} Fix it in this workspace, then publish.` : said))

/** Whether who publishes this can fix a file of the site's code in it (story 1283). */
export const fixesCodeIn = (
  principal: Principal | null,
  workspace: { changeOnly: boolean } | undefined,
): boolean =>
  principal !== null && workspace?.changeOnly === false && mayChangeArea(principal, 'code')
