/** Whose work of Main's a workspace, or a change, was made for at the upgrade (stories 1121, 1122). */
import { normaliseUuid } from '@crombolo/core'

export interface MovedFromMain {
  /** What was moved: drafts saved over what is live, or the time of a page or a Library item. */
  what: 'drafts' | 'times'
  /** The key of whoever saved or set them; null where they are of people who have left. */
  who: string | null
  /** In one of people who have left, whose each item was, by its key. */
  whose: Record<string, string>
  /** The keys of those told of it. */
  told: string[]
  /** The time a page had, at which it goes live as it would have: with no approval. */
  at?: Date
}

export function movedFromMainOf(stored: string | null | undefined): MovedFromMain | undefined {
  if (!stored) return undefined
  const { what, who, whose, told, at } = JSON.parse(stored) as Partial<MovedFromMain>
  return {
    what: what === 'times' ? 'times' : 'drafts',
    who: who ? normaliseUuid(who) : null,
    whose: whose ?? {},
    told: (told ?? []).map(normaliseUuid),
    ...(at ? { at: new Date(at) } : {}),
  }
}

/** Whether a change goes live as the time it was made from would have: as it was made, and at that time. Pure. */
export const asTimed = (change: {
  changeOnly?: boolean | undefined
  movedFromMain?: MovedFromMain | undefined
  goLive?: { at: Date } | undefined
}): boolean =>
  change.changeOnly === true &&
  change.movedFromMain?.what === 'times' &&
  change.movedFromMain.at?.getTime() === change.goLive?.at.getTime()
