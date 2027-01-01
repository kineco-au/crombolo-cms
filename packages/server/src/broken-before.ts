/** Story 1283: what of a site's components was broken before a publish, and what the publish breaks. */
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

/** One that can't be loaded from these, and the site takes none of its components anew. */
const HOLDING = [ACTIONS_DIR, ROUTES_DIR, MIDDLEWARE_DIR].map((dir) => `components/${dir}`)

/** What a publish says of them. */
export const brokenBeforeWords = (problems: readonly ComponentProblem[]): string[] => [
  ...problems.map((p) => `${p.file} was broken before this was published: ${p.message}`),
  ...(problems.some(({ file }) => HOLDING.some((dir) => file === dir || file.startsWith(`${dir}/`)))
    ? ['The live site keeps the components it has until that is put right.']
    : []),
]
