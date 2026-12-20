/**
 * Story 687: turning workflows off, for the whole site or one: each workspace waiting on them
 * accepted or rejected, and for all of them what becomes of their configuration. Pure.
 */

/** What a waiting workspace's row says under its name. */
export const waitingLine = (row) =>
  [
    `Sent by ${row.sentBy}`,
    row.alsoWaitingOn?.length > 0
      ? `also waiting on ${row.alsoWaitingOn.join(', ')}`
      : row.state === 'sent-back'
        ? 'Sent back'
        : 'Waiting for approval',
  ].join(' · ')

/** Whether *Turn off* may be pressed: every workspace decided, and for all, the configuration. */
export const turnOffReady = ({ waiting, picks, configuration, all }) =>
  waiting.every((row) => picks[row.key] === 'accept' || picks[row.key] === 'reject') &&
  (!all || configuration === 'keep' || configuration === 'remove')

/** What turning off sends. */
export const turnOffBody = ({ waiting, picks, configuration, all }) => ({
  on: false,
  accept: waiting.filter((row) => picks[row.key] === 'accept').map((row) => row.key),
  reject: waiting.filter((row) => picks[row.key] === 'reject').map((row) => row.key),
  ...(all ? { configuration } : {}),
})

/** The headline of the view, and its button. */
export const turnOffWords = (name) =>
  name
    ? { headline: `Turn off ${name}`, action: 'Turn off' }
    : { headline: 'Turn off workflows', action: 'Turn off workflows' }

/** Whether the site's toggle may be turned here: an administrator, and not fixed by its configuration. */
export const mayTurnAll = (state) => Boolean(state?.mayTurn) && state?.fixed === null
