/** Ends the processes a server started, and waits until each has gone (story 818). */

/** How long a process asked to end has before it is killed. */
export const END_WITHIN_MS = 2_000

interface Ending {
  kill(signal?: 'SIGKILL'): void
  readonly exited: Promise<unknown>
}

export function processEndings(withinMs = END_WITHIN_MS) {
  const going = new Set<Promise<void>>()

  const ended = async (proc: Ending) => {
    proc.kill()
    const timer = setTimeout(() => proc.kill('SIGKILL'), withinMs)
    try {
      await proc.exited
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    /** Asks a process to end, and kills it if it has not within its time. */
    end(proc: Ending): void {
      const one: Promise<void> = ended(proc).finally(() => going.delete(one))
      going.add(one)
    },

    /** Once every process asked to end has gone. */
    async gone(): Promise<void> {
      await Promise.all(going)
    },
  }
}
