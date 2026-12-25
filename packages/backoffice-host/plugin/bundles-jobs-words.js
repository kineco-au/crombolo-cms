/** What the Marketplace and Installed say of a job the site's host carries out (story 824). Pure. */

const DOING = { install: 'Installing', remove: 'Removing' }
const NOT = { install: 'Not installed', upgrade: 'Not upgraded', remove: 'Not removed' }
const VERB = { install: 'installing', upgrade: 'upgrading', remove: 'removing' }

export const underWay = (job) => job?.state === 'working'

/** 10:01 for today, with the day before it for any other. */
export function clock(iso, now = new Date()) {
  const at = new Date(iso)
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return at.toDateString() === now.toDateString()
    ? time
    : `${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`
}

/** What the box around a job says: how it looks, its headline and lines, and who asked. */
export function jobWords(job, now) {
  const who = `${job.askedBy}, ${clock(job.askedAt, now)}`
  if (underWay(job)) {
    const lines = job.message ? [job.message] : []
    return job.silentSince
      ? { look: 'silent', headline: `No answer since ${clock(job.silentSince, now)}`, lines, who }
      : {
          look: 'working',
          headline: DOING[job.kind] ?? `Upgrading to ${job.version}`,
          lines,
          who,
        }
  }
  return {
    look: 'failed',
    headline:
      job.state === 'refused'
        ? 'Refused'
        : job.restarting
          ? 'Not restarted'
          : job.state === 'not-started'
            ? 'Not started'
            : NOT[job.kind],
    lines: job.state === 'given-up' ? [`Given up by ${job.endedBy}.`] : (job.reasons ?? []),
    who,
  }
}

/** The tag beside an extension in the list. */
export const jobTag = (job) => DOING[job.kind] ?? 'Upgrading'

/** What is asked before giving up. */
export const giveUpWords = (job) => ({
  headline: `Give up on ${VERB[job.kind]} ${job.name}?`,
  content:
    job.kind === 'install'
      ? 'If it arrives later, it stays off.'
      : job.kind === 'remove'
        ? 'It stays off. Its data is kept.'
        : '',
  confirmLabel: 'Give up',
})

/** What ended between two reads, so the screen reads the rest again and says what is worth saying. */
export function endedSince(before, now) {
  const was = new Map((before ?? []).filter(underWay).map((job) => [job.job, job]))
  const ended = (now ?? []).filter((job) => was.has(job.job) && !underWay(job))
  return {
    ended,
    says: ended
      .filter((job) => job.state === 'done' && job.message)
      .map((job) => job.message)
      .join(' '),
  }
}
