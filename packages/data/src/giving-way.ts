/**
 * SQLite's statements hold the server's one thread, so work that somebody waits for as a job lets
 * the event loop turn every so often, for a look at the job to be answered (`looking.ts`, story
 * 1257). Nobody is let at its transaction meanwhile: what others ask waits (`connection-queue.ts`).
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { changeWork } from './change-work.ts'

/** How long such work holds the thread before it lets it go for a turn. */
const HELD_MS = 200

const held = new AsyncLocalStorage<() => void>()

/** Runs `work`, telling of each statement of its own that waits for another's transaction. */
export const tellingHeld = <T>(tell: () => void, work: () => T): T => held.run(tell, work)

/** Tells whoever asked to hear of it that what this chain asks has to wait. */
export const tellHeld = (): void => held.getStore()?.()

const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

/** One for each connection. */
export class Turns {
  #last = performance.now()

  /** Before a statement: undefined where it may run at once. */
  before(): Promise<void> | undefined {
    return changeWork() && performance.now() - this.#last > HELD_MS ? this.#give() : undefined
  }

  async #give(): Promise<void> {
    await turn()
    this.#last = performance.now()
  }
}
