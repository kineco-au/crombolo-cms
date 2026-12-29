/** A server stopped for good at a named point, with others on its database carrying on. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { atStopPoints, type StopPoint } from '@crombolo/core'

/** Starts `work` and answers once it has reached `point` for the `nth` time, where it stays. */
export async function stoppedAt(
  point: StopPoint,
  work: () => Promise<unknown>,
  nth = 1,
): Promise<void> {
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve
  })
  let times = 0
  const over = atStopPoints((at) => {
    if (at !== point || ++times < nth) return
    arrive()
    return new Promise<void>(() => {})
  })
  const ended = work().then(async (done) => {
    const said = done instanceof Response ? `${done.status} ${await done.text()}` : String(done)
    throw new Error(`It never reached ${point}: ${said}`)
  })
  try {
    await Promise.race([arrived, ended])
    // One process is both servers here: a write the stopped one began beside this ends first.
    await Bun.sleep(300)
  } finally {
    over()
  }
}

/** Runs `then` the first time `work` reaches `point`, and answers what `work` does. */
export async function meanwhile<T>(
  point: StopPoint,
  then: () => Promise<unknown>,
  work: () => Promise<T>,
): Promise<T> {
  let done = false
  // As a request of its own, not one inside the transaction it interrupts.
  const outside = AsyncLocalStorage.snapshot()
  const over = atStopPoints(async (at) => {
    if (at !== point || done) return
    done = true
    await outside(then)
  })
  try {
    const answer = await work()
    if (!done) throw new Error(`It never reached ${point}.`)
    return answer
  } finally {
    over()
  }
}
