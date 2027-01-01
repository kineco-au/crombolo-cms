/** When an approval publishes, and what a server that stopped left approved (story 1262). Pure. */

/** The states of a workflow's part that asks for nothing more. */
export const PART_DONE: ReadonlySet<string> = new Set(['approved', 'skipped', 'not-approved'])

/**
 * Whether a request still waiting has had its last approval since before `before`, so that no
 * server is publishing it. One set aside for *Publish without approval*, as before 0.118.0, is
 * asked for again by name; one with a time or in a release goes on, as it always has.
 */
export function leftApproved(
  request: { sentAt: Date; publishAt: Date | null },
  parts: ReadonlyArray<{ state: string; finishedAt: Date | null }>,
  { inRelease, before }: { inRelease: boolean; before: Date },
): boolean {
  if (parts.length === 0 || !parts.every((p) => PART_DONE.has(p.state))) return false
  const asked = parts.some((p) => p.state === 'not-approved')
  if (asked && !request.publishAt && !inRelease) return false
  const last = Math.max(...parts.map((p) => +(p.finishedAt ?? request.sentAt)))
  return last <= before.getTime()
}

interface Part {
  state: string
  stages: ReadonlyArray<{ state: string; approvals: number; needed: number }>
}

/** Whether approving a stage of each of `deciding` is the last approval a request waits for. */
export const approvesWhole = <P extends Part>(
  parts: readonly P[],
  deciding: readonly P[],
): boolean =>
  parts.every((p) => {
    if (p.state === 'approved' || p.state === 'skipped') return true
    const left = p.stages.filter((s) => s.state === 'waiting' || s.state === 'pending')
    const [stage] = left
    return (
      deciding.includes(p) &&
      left.length === 1 &&
      stage !== undefined &&
      stage.approvals + 1 >= stage.needed
    )
  })
