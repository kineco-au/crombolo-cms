/**
 * Story 829: when the back office reads again what this site knows of the live site. Each reason
 * to ask calls `ask()`; a read is made at most once every `AT_MOST_EVERY_MS`, one asked for
 * sooner made once that time is up, never while the tab is hidden, and every `EVERY_MS` while it
 * shows. `soon()`, for something known to have changed, waits only `SOON_MS` (story 859). No DOM:
 * the tab's state and the clock are given.
 */

/** The fewest milliseconds between two reads. */
export const AT_MOST_EVERY_MS = 30_000

/** The fewest milliseconds between a read and one asked for as something changed. */
export const SOON_MS = 2_000

/** How often the tab, while it shows, reads again with nothing else asking. */
export const EVERY_MS = 5 * 60_000

const CLOCK = {
  now: () => Date.now(),
  setTimeout: (work, ms) => setTimeout(work, ms),
  clearTimeout: (timer) => clearTimeout(timer),
}

/**
 * @param {() => void} read makes one read
 * @param {() => boolean} hidden whether the tab is hidden now
 * @param {{ now: () => number, setTimeout: Function, clearTimeout: Function }} [clock]
 * @returns {{ ask: () => void, soon: () => void, shown: () => void, stop: () => void }} `shown` is
 *   called as the tab's visibility changes; the read made as the back office loaded counts as the first
 */
export function liveSiteAsks(read, hidden, clock = CLOCK) {
  let last = clock.now()
  let waiting
  let every
  /** Whether a read asked for with `soon` is still to be made. */
  let changed = false

  const clear = () => {
    if (waiting !== undefined) clock.clearTimeout(waiting)
    if (every !== undefined) clock.clearTimeout(every)
    waiting = undefined
    every = undefined
  }

  const run = () => {
    clear()
    if (hidden()) return
    changed = false
    last = clock.now()
    every = clock.setTimeout(ask, EVERY_MS)
    read()
  }

  function ask() {
    if (hidden() || waiting !== undefined) return
    const wait = last + AT_MOST_EVERY_MS - clock.now()
    if (wait <= 0) run()
    else waiting = clock.setTimeout(run, wait)
  }

  /** Always by the timer, so that the many asked for at one moment are one read. */
  function soon() {
    const already = changed && waiting !== undefined
    changed = true
    if (hidden() || already) return
    if (waiting !== undefined) clock.clearTimeout(waiting)
    waiting = clock.setTimeout(run, Math.max(0, last + SOON_MS - clock.now()))
  }

  if (!hidden()) every = clock.setTimeout(ask, EVERY_MS)

  return {
    ask,
    soon,
    shown() {
      if (hidden()) clear()
      else if (changed) soon()
      else ask()
    },
    stop: clear,
  }
}
