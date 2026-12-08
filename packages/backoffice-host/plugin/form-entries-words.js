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
 * The Form entries group of Approvals' tree from a side's overview: each form with its count
 * of entries and of those to review. Pure.
 *
 * @param {{ forms?: Array<{ key: string, name: string, entries: number, toReview: number }>,
 *   toReview?: number } | undefined} overview
 */
export function entriesTree(overview) {
  if (!overview) return undefined
  return {
    toReview: overview.toReview ?? 0,
    forms: (overview.forms ?? []).map((form) => ({
      key: form.key,
      name: form.name,
      count: form.entries,
      toReview: form.toReview,
    })),
  }
}
