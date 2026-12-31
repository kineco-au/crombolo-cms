/** Whose work of Main's a workspace was opened for at the upgrade (story 1121). */
import { normaliseUuid } from '@crombolo/core'

export interface MovedFromMain {
  /** What was moved: drafts saved over what is live. */
  what: 'drafts'
  /** The key of whoever saved them; null where they are of people who have left. */
  who: string | null
  /** In one of people who have left, whose each item was, by its key. */
  whose: Record<string, string>
  /** The keys of those told of it. */
  told: string[]
}

export function movedFromMainOf(stored: string | null | undefined): MovedFromMain | undefined {
  if (!stored) return undefined
  const { who, whose, told } = JSON.parse(stored) as Partial<MovedFromMain>
  return {
    what: 'drafts',
    who: who ? normaliseUuid(who) : null,
    whose: whose ?? {},
    told: (told ?? []).map(normaliseUuid),
  }
}
