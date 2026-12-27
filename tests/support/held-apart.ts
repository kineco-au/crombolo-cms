/**
 * Story 924: what another server does between a text being stored and being named, made certain:
 * it is started after each statement that looks for or stores a text, and given time to finish.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db } from '@crombolo/data'

const LOOKS_OR_STORES = /^\s*(insert into "?file_blob\b|select [\s\S]* from "?file_blob\b)/i

const others = new AsyncLocalStorage<true>()

type Statement = (this: Db, sql: string, params?: unknown[]) => Promise<unknown>

/** Runs `work` with `other` started at each such moment, and answers how many there were. */
export async function heldApart(
  db: Db,
  other: () => Promise<unknown>,
  work: () => Promise<unknown>,
): Promise<number> {
  const outside = AsyncLocalStorage.snapshot()
  const handle = Object.getPrototypeOf(db) as Record<string, Statement>
  const names = ['query', 'exec', 'run'] as const
  const was = names.map((name) => handle[name] as Statement)
  const started: Promise<unknown>[] = []
  for (const [i, name] of names.entries())
    handle[name] = async function (sql, params) {
      const answer = await (was[i] as Statement).call(this, sql, params)
      if (others.getStore() || !LOOKS_OR_STORES.test(sql)) return answer
      const running = outside(() => others.run(true, other))
      running.catch(() => {})
      started.push(running)
      // In a transaction, the other waits for it to end: it is not waited for here.
      await Promise.race([running.catch(() => {}), Bun.sleep(60)])
      return answer
    }
  try {
    await work()
    await Promise.all(started)
  } finally {
    for (const [i, name] of names.entries()) handle[name] = was[i] as Statement
  }
  return started.length
}
