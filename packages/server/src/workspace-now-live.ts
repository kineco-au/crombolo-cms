/**
 * Story 793: which pages of a workspace open at the upgrade now go live when it is published.
 * docs/workspaces.md, "Open at the upgrade".
 */
import type { MergePlan } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import type { Workspace } from '@crombolo/data'

export interface NowLivePage {
  key: string
  name: string
}

/** Of the pages it kept at the upgrade, those that go live though nobody published them there. */
export function nowLivePages(
  workspace: Pick<Workspace, 'nowLive'>,
  plan: MergePlan,
): NowLivePage[] {
  const kept = new Set((workspace.nowLive?.pages ?? []).map(normaliseUuid))
  return plan.pages.flatMap(({ page, name, publish }) => {
    if (!publish || !kept.has(normaliseUuid(page.key))) return []
    const already =
      page.cultures.length > 0
        ? page.cultures.every((c) => c.here || !publish.cultures?.includes(c.iso))
        : page.published.here
    return already ? [] : [{ key: normaliseUuid(page.key), name }]
  })
}
