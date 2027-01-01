/** Redirects a test needs there. */
import { type Db, RedirectRepository } from '@crombolo/data'

/** One added by hand, as an extension adds it, from `/by-hand`; its key. */
export async function redirectByHand(db: Db): Promise<string> {
  const { key } = await new RedirectRepository(db).save({
    source: 'manual',
    matchKind: 'exact',
    pattern: '/by-hand',
    rootKey: null,
    culture: null,
    targetKind: 'path',
    target: '/home',
    statusCode: 301,
    sortOrder: 0,
  })
  return key
}
