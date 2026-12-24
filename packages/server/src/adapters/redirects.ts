/**
 * The redirect rows as the backoffice reads them.
 *
 * `destinationUrl` is resolved for display: a rule pointing at a document shows
 * where that document lives now, so the dashboard never shows a stale target. A
 * rule the site configured is reported as such and refuses to be deleted — the
 * config file owns it, and the next boot would put it back.
 */

import type { RedirectListing, RedirectPort } from '@crombolo/api-management/domain'
import type { Page } from '@crombolo/core'
import {
  appendCacheInstruction,
  type Db,
  RedirectRepository,
  type RedirectRow,
  SITE_REDIRECTS_FILE,
} from '@crombolo/data'
import type { PublishedCache } from '@crombolo/render'
import { recordSettingsEdit } from '../settings-edits.ts'

export function createRedirectPort(
  db: Db,
  cache: PublishedCache | undefined,
  options: {
    isTracking: boolean
    onChange?: () => void
    nodeId?: string
    /** Story 544: why a hand-made rule is not removed here, while content is locked. */
    locked?: () => { title: string; detail: string } | undefined
  },
): RedirectPort {
  const redirects = new RedirectRepository(db)

  /** The pattern as a visitor would type it, hostname included when one scopes it. */
  const originalUrl = async (row: RedirectRow): Promise<string> => {
    const suffix =
      row.matchKind === 'prefix' ? `${row.pattern === '/' ? '' : row.pattern}/*` : row.pattern
    if (row.rootKey === null) return suffix
    const snapshot = await cache?.snapshot()
    const domain = snapshot?.domains.find(
      (d) => !d.isWildcard && snapshot.domainRoots.get(d.nodeId) === row.rootKey,
    )
    return domain ? `//${domain.domainName}${suffix === '/' ? '/' : suffix}` : suffix
  }

  const destinationUrl = async (row: RedirectRow): Promise<string> => {
    if (row.targetKind !== 'document') return row.target
    const content = await cache?.byKey(row.target, row.culture)
    return content && content.url !== '#' ? content.url : ''
  }

  const listing = async (row: RedirectRow): Promise<RedirectListing> => ({
    key: row.key,
    originalUrl: await originalUrl(row),
    destinationUrl: await destinationUrl(row),
    culture: row.culture,
    documentKey: row.targetKind === 'document' ? row.target : null,
    created: row.createDate,
    isConfigured: row.source === 'config',
  })

  const page = async (result: {
    total: number
    items: RedirectRow[]
  }): Promise<Page<RedirectListing>> => ({
    total: result.total,
    items: await Promise.all(result.items.map(listing)),
  })

  return {
    list: async (filter, paging) => page(await redirects.list({ filter, ...paging })),
    byDocument: async (key, paging) => page(await redirects.byDocument(key, paging)),
    async remove(key, by) {
      const found = await redirects.byKey(key)
      if (!found) return 'notFound'
      if (found.source === 'config') return 'configured'
      const manual = found.source === 'manual'
      const refused = manual ? options.locked?.() : undefined
      if (refused) return { refused }
      // The rules live in the published cache's snapshot: every node is told in
      // the delete's own transaction (story 174), and this one drops its copy.
      const remove = (on: Db = db) =>
        on.transaction(async (tx) => {
          await new RedirectRepository(tx).delete(key)
          await appendCacheInstruction(tx, {
            kind: 'content',
            payload: { redirects: true },
            by: options.nodeId,
          })
        })
      // Story 544: a hand-made rule is content, its removal someone's edit.
      if (manual) await recordSettingsEdit(db, SITE_REDIRECTS_FILE, by, remove)
      else await remove()
      options.onChange?.()
      return 'deleted'
    },
    isTracking: () => options.isTracking,
  }
}
