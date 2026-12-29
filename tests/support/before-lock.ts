/** Something done by another between what a write read and the lock it is made under (961, 1028). */
import type { Db } from '@crombolo/data'

/** `db`, with `then` run once as a lock is next asked for. */
export function beforeLock(db: Db, then: () => Promise<unknown>): Db {
  let done = false
  const locks = new Proxy(db.locks, {
    get: (target, name) =>
      name === 'withLock'
        ? async (id: never, fn: () => Promise<unknown>) => {
            if (!done) {
              done = true
              await then()
            }
            return target.withLock(id, fn)
          }
        : Reflect.get(target, name).bind(target),
  })
  return new Proxy(db, {
    get: (target, name) => {
      if (name === 'locks') return locks
      const value = Reflect.get(target, name)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
