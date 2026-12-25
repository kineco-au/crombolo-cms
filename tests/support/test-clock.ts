/** Story 829: a clock that moves only as the test says, running what falls due. */
export function testClock() {
  let now = 0
  let next = 0
  const timers = new Map<number, { at: number; work: () => void }>()
  return {
    now: () => now,
    setTimeout: (work: () => void, ms: number) => {
      next += 1
      timers.set(next, { at: now + ms, work })
      return next
    },
    clearTimeout: (id: number) => timers.delete(id),
    pending: () => timers.size,
    advance(ms: number) {
      const until = now + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, t]) => t.at <= until)
          .sort(([, a], [, b]) => a.at - b.at)[0]
        if (!due) break
        timers.delete(due[0])
        now = due[1].at
        due[1].work()
      }
      now = until
    },
  }
}
