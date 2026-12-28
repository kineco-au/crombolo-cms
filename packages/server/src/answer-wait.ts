/**
 * How long a request that changed content waits for the site to be read again before it is
 * answered (story 945). docs/performance.md, "What a change drops".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { PublishedCache } from '@crombolo/render'

/** What a request changed: a publish that kept every address, or anything else. */
export interface ChangesNoted {
  addressesKept: boolean
  others: boolean
}

/** Long enough that all but a large site is read again, so whoever published sees it at once. */
export const PUBLISH_WAIT_MS = 2_000

const noting = new AsyncLocalStorage<ChangesNoted>()

export function notingChanges<T>(noted: ChangesNoted, run: () => T): T {
  return noting.run(noted, run)
}

export function noteChange(addressesKept: boolean): void {
  const noted = noting.getStore()
  if (noted) noted[addressesKept ? 'addressesKept' : 'others'] = true
}

/** Waits until `cache` holds what the request changed; at most `most` for publishes that kept every address. */
export async function changesServed(
  cache: Pick<PublishedCache, 'fresh' | 'stale'>,
  noted: ChangesNoted,
  most = PUBLISH_WAIT_MS,
): Promise<void> {
  if (!cache.stale) return
  const built = cache.fresh().then(
    () => {},
    () => {},
  )
  if (!noted.addressesKept || noted.others) return built
  let timer: ReturnType<typeof setTimeout> | undefined
  const enough = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, most)
  })
  await Promise.race([built, enough]).finally(() => clearTimeout(timer))
}
