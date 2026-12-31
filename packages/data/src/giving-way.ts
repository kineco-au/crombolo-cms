/**
 * SQLite's statements hold the server's one thread, so work that somebody waits for as a job lets
 * the event loop turn every so often: its sign of life and a look at the job get through (story
 * 1257). Nobody else is let at the database meanwhile, as nobody was while the thread was held:
 * they would read what isn't committed, and have what they write undone with it.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { changeWork } from './change-work.ts'

/** How long such work holds the thread before it lets it go for a turn. */
const HELD_MS = 200

const letIn = new AsyncLocalStorage<true>()

/** Runs what only looks at a job, which may read the database while its work gives way. */
export const besideWork = <T>(look: () => T): T => letIn.run(true, look)

const held = new AsyncLocalStorage<() => void>()

/** Runs `work`, telling of each statement of its own that is held until a job's work lets go. */
export const tellingHeld = <T>(tell: () => void, work: () => T): T => held.run(tell, work)

const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

/** One for each connection. */
export class Turns {
  /** The work that gives way now, and how many of its statements wait for their turn. */
  #work: object | undefined
  #giving = 0
  #last = performance.now()

  /** Before a statement: undefined where it may run at once. */
  before(): Promise<void> | undefined {
    if (letIn.getStore()) return undefined
    const work = changeWork()
    if (this.#giving > 0 && this.#work !== work) return this.#others(work)
    return work && performance.now() - this.#last > HELD_MS ? this.#give(work) : undefined
  }

  async #give(work: object): Promise<void> {
    this.#work = work
    this.#giving++
    try {
      await turn()
    } finally {
      this.#giving--
      this.#last = performance.now()
    }
  }

  /** Once the work ends, or waits for something itself. */
  async #others(work: object | undefined): Promise<void> {
    held.getStore()?.()
    while (this.#giving > 0 && this.#work !== work) await turn()
  }
}
