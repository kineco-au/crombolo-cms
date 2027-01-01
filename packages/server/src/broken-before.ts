/** Story 1283: what of a site's components was broken before a publish, and what the publish breaks. */
import type { ComponentProblem } from './components.ts'

/** A publish's own problems, and those that were there before it. */
export interface BrokenBefore {
  stops: ComponentProblem[]
  before: ComponentProblem[]
}

export function brokenBefore(
  after: readonly ComponentProblem[],
  _before: readonly ComponentProblem[],
  _written: ReadonlySet<string>,
): BrokenBefore {
  return { stops: [...after], before: [] }
}

export const brokenBeforeWords = (_problems: readonly ComponentProblem[]): string[] => []
