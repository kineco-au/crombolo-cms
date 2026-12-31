/**
 * Story 1117: a workspace that puts pages up published with a time to unpublish, and what is held
 * once that time comes: those pages are down, but for those gone or in the bin, and nothing else.
 */
import type { State } from './operation-rules.ts'
import { closeChanges } from './operation-site.ts'
import { type OperationsSite, WORKSPACES } from './workspace-operations.ts'

const DAY = 86_400_000

export interface PutUpThere {
  key: string
  cultures: string[] | null
}

/** Those put up until a time, by the workspaces published so far. */
export interface Untils {
  at: Date
  up: PutUpThere[]
}
export const untils = (): Untils => ({ at: new Date(Date.now() + DAY), up: [] })

/** What a publish is sent with, and noted once it is done; nothing where it puts no page up. */
export async function withUntil(s: OperationsSite, workspace: string, its: Untils | undefined) {
  if (!its) return { body: {}, done: () => {} }
  const plan = await s.send('GET', `${WORKSPACES}/${workspace}/publish`)
  const { putUp = [] } = (await plan.json()) as { putUp?: PutUpThere[] }
  return {
    body: putUp.length > 0 ? { until: its.at.toISOString() } : {},
    done: () => void its.up.push(...putUp),
  }
}

/** Has the time come; what is said is what was not published at it. */
export async function timeComes(s: OperationsSite, { at }: Untils): Promise<string[]> {
  await s.h.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
  await closeChanges(s)
  const { items } = await s.h.json<{
    items: Array<{ name: string; state: string; goLive?: { reason: string | null } }>
  }>(WORKSPACES)
  return items.flatMap(({ name, state, goLive }) =>
    state === 'open' && goLive ? [`${name} was not published: ${goLive.reason}`] : [],
  )
}

/** Main as it is to be after it. Pure. */
export function takenDown(state: State, { up }: Untils): State {
  const next = new Map(state)
  for (const { key } of up) {
    const item = next.get(key)
    if (item && !item.binned) next.set(key, { ...item, live: null })
  }
  return next
}
