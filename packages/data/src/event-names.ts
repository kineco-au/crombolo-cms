/** The events renamed in migration 165, as a webhook stores them and as they are named now. */

/** Each event as a webhook named it, and its name now. */
export const EVENTS_RENAMED_IN_165: ReadonlyArray<readonly [string, string]> = [
  ['Crombolo.WorkspaceMerged', 'Crombolo.WorkspacePublished'],
  ['Crombolo.MergedWithoutApproval', 'Crombolo.PublishedWithoutApproval'],
]

/** An event as it is named now; anything else unchanged. */
export const currentEvent = (alias: string): string =>
  EVENTS_RENAMED_IN_165.find(([was]) => was === alias)?.[1] ?? alias

/** Events as a webhook stores them: a renamed one with its name before, for the release before. */
export const eventsStored = (events: readonly string[]): string[] => {
  const before = EVENTS_RENAMED_IN_165.filter(([, now]) => events.includes(now)).map(([was]) => was)
  return [...new Set([...events, ...before])]
}
