/** Story 1204: what a site sets in Main alone, left out of a change that goes to another site. */
import type { ChangeBundle } from '@crombolo/transfer'
import { changeFileProblem, MEMBER_TYPE_PLACE, WORKFLOW_PLACE } from './workspace-schema.ts'

/** Why a member type's or a workflow's file stays on its own site; undefined for any other. Pure. */
export function setInMainAlone(path: string): string | undefined {
  const problem = changeFileProblem(path)
  return problem === MEMBER_TYPE_PLACE || problem === WORKFLOW_PLACE ? problem : undefined
}

/** A change without those files, each named in `leftOut`. Pure. */
export function withoutSetInMain<
  C extends { files: ReadonlyArray<{ path: string }>; leftOut?: string[] },
>(change: C): C {
  const own = change.files.filter(({ path }) => setInMainAlone(path))
  if (own.length === 0) return change
  return {
    ...change,
    files: change.files.filter((file) => !own.includes(file)),
    leftOut: [...new Set([...(change.leftOut ?? []), ...own.map(({ path }) => path)])],
  }
}

/** Whether there is nothing in it to take, as all it held was such files. Pure. */
export const holdsNothingElse = (
  change: Pick<ChangeBundle, 'files' | 'pages' | 'orders' | 'rules' | 'folders' | 'leftOut'>,
): boolean =>
  (change.leftOut ?? []).some(setInMainAlone) &&
  [change.files, change.pages, change.orders, change.rules, change.folders].every(
    (held) => (held ?? []).length === 0,
  )
