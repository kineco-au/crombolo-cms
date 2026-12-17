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
