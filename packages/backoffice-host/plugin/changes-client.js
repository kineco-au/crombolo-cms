/** The back office's calls to a site's changes (story 1149). */
import { callerOf } from './api.js'

const call = callerOf('changes', { otherwise: 'That change could not be found.' })

/** The most the server gives at once. */
const ALL = 200

export const changesApi = {
  /** Every one not published yet that stands so, with those the person may not open. */
  async waiting(state) {
    const items = []
    for (;;) {
      const page = await call(`?state=${state}&others=true&skip=${items.length}&take=${ALL}`)
      items.push(...page.items)
      if (page.items.length === 0 || items.length >= page.total) return items
    }
  },
  /** `{ total, items }`, the first `shown` of those published, newest first. */
  async published(from, shown) {
    const items = []
    let total = 0
    while (items.length < shown) {
      const take = Math.min(ALL, shown - items.length)
      const page = await call(`?skip=${from + items.length}&take=${take}`)
      total = page.total
      items.push(...page.items)
      if (page.items.length < take) break
    }
    return { total, items }
  },
  /** One with all it changes, by its id, or by its workspace's key. */
  one: (id) => call(`/${encodeURIComponent(id)}?undo=true`),
}
