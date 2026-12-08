/** What Approvals says of form entries (story 542). Pure. */

const STATE_WORDS = { submitted: 'Waiting', approved: 'Approved', rejected: 'Rejected' }

/** An entry's state in words, and which decisions it can still take. */
export function entryShown(entry) {
  return {
    state: STATE_WORDS[entry.state] ?? entry.state,
    approvable: entry.state !== 'approved',
    rejectable: entry.state !== 'rejected',
  }
}

/**
 * The Form entries group of Approvals' tree from the overview: each form with entries, with
 * its count, and Sent here when another site holds the rest. Pure.
 *
 * @param {{ forms?: Array<{ key: string, name: string, entries: number, toReview: number }>,
 *   sentHere?: { forms: Array<{ key: string, name: string, entries: number }> },
 *   toReview?: number, source?: string | null, unavailable?: boolean } | undefined} overview
 */
export function entriesTree(overview) {
  if (!overview) return undefined
  const forms = (overview.forms ?? []).map((form) => ({
    key: form.key,
    name: form.name,
    count: form.entries,
    toReview: form.toReview,
  }))
  const sentHere = overview.source
    ? (overview.sentHere?.forms ?? [])
        .filter((form) => form.entries > 0)
        .map((form) => ({ key: form.key, name: form.name, count: form.entries }))
    : undefined
  return {
    toReview: overview.toReview ?? 0,
    forms,
    sentHere,
    unavailable: overview.unavailable === true,
    message: overview.message,
  }
}
