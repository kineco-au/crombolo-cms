/** A language's times on a page or Library item, as a publish request gives them (story 911). Pure. */
export interface ScheduleEntry {
  culture: string | null
  publishTime: Date | null
  unpublishTime: Date | null
  /** Publish now: the request gave this language no schedule. Without it, its times are only set or cleared. */
  now?: true
}

/** Whether an entry publishes now: it carries no schedule, or its time has passed (story 911). Pure. */
export const publishesNow = (entry: ScheduleEntry, now = Date.now()): boolean =>
  entry.now === true || (entry.publishTime !== null && entry.publishTime.getTime() <= now)

/** What a request that only sets or clears times did. */
export type ScheduleDid = 'publish' | 'unpublish' | 'cleared'

export const scheduleDid = (entries: readonly ScheduleEntry[]): ScheduleDid =>
  entries.some((e) => e.publishTime !== null)
    ? 'publish'
    : entries.some((e) => e.unpublishTime !== null)
      ? 'unpublish'
      : 'cleared'

/** What is said of a request that only set or cleared times: to who asked, and in the audit log. */
export const SCHEDULE_SAID: Record<ScheduleDid, string> = {
  publish: 'Publishing scheduled',
  unpublish: 'Unpublishing scheduled',
  cleared: 'Schedule cleared',
}
