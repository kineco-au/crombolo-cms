/**
 * What is left of a property's tokens (story 625), as each answer says it, so Google stops being
 * asked before they are gone. docs/analytics.md, "What a page's tab costs".
 */

interface QuotaStatus {
  consumed?: number
  remaining?: number
}

export interface PropertyQuota {
  tokensPerDay?: QuotaStatus
  tokensPerHour?: QuotaStatus
  tokensPerProjectPerHour?: QuotaStatus
}

/** The fewest tokens left at which Google is still asked; more once an answer has cost more. */
export const TOKENS_KEPT_BACK = 200
const HOUR_MS = 3_600_000

/** The next midnight, Pacific Standard Time, when a day's tokens are given again. Pure. */
export function nextQuotaDay(now: number): number {
  const DAY = 24 * HOUR_MS
  return (Math.floor((now - 8 * HOUR_MS) / DAY) + 1) * DAY + 8 * HOUR_MS
}

export function quotaGuard() {
  const until = new Map<string, number>()
  const dearest = new Map<string, number>()
  return {
    /** Whether a property's tokens are nearly gone, so it is not to be asked yet. */
    spent: (property: string) => Date.now() < (until.get(property) ?? 0),
    note(property: string, quotas: ReadonlyArray<PropertyQuota | undefined>) {
      const said = (name: keyof PropertyQuota) => quotas.map((q) => q?.[name])
      const cost = said('tokensPerDay').reduce((sum, s) => sum + (s?.consumed ?? 0), 0)
      const most = Math.max(cost, dearest.get(property) ?? 0)
      dearest.set(property, most)
      const low = (name: keyof PropertyQuota) =>
        said(name).some((s) => s && (s.remaining ?? 0) < Math.max(TOKENS_KEPT_BACK, most * 2))
      const now = Date.now()
      if (low('tokensPerDay')) until.set(property, nextQuotaDay(now))
      else if (low('tokensPerHour') || low('tokensPerProjectPerHour'))
        until.set(property, now + HOUR_MS)
    },
  }
}
