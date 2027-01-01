/** What a request's work has to tell the person beside its answer (story 1285). */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { EventMessage } from '@crombolo/core'

const telling = new AsyncLocalStorage<EventMessage[]>()

/** Runs `work`, whose warnings are added to `told`. */
export const tellingIn = <T>(told: EventMessage[], work: () => Promise<T>): Promise<T> =>
  telling.run(told, work)

/** Tells each of these once, where the request can. */
export function saidBeside(warnings: readonly string[]): void {
  const told = telling.getStore()
  for (const message of warnings)
    if (told && !told.some((one) => one.message === message))
      told.push({ category: 'Types', message, type: 'Warning' })
}
