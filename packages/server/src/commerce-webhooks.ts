/**
 * `POST /crombolo/commerce/webhooks` (story 568): the shop saying something
 * changed. The connector checks the signature over the raw body; a delivery seen
 * within the day is answered and nothing more. Otherwise each node is told to ask
 * again (the `commerce` cache instruction), and `Crombolo.Commerce*Changed` is
 * raised for webhooks and bundles, carrying the item's purge tag. Both happen again
 * after `COMMERCE_LOOK_AGAIN_MS` (story 578). A locked site
 * takes it too: it changes caches, not content.
 */
import type { CommerceConnector, CommerceRef } from '@crombolo/core'
import {
  appendCacheInstruction,
  ContentEventRepository,
  type Db,
  DbDate,
  stampCommerceArrival,
} from '@crombolo/data'
import type { CommerceCache } from './commerce-cache.ts'
import type { CommerceHandleIndex } from './commerce-handles.ts'
import { logger } from './logging.ts'

const log = logger('Commerce')

export const COMMERCE_WEBHOOK_PATH = '/crombolo/commerce/webhooks'
export const COMMERCE_PRODUCT_CHANGED = 'Crombolo.CommerceProductChanged'
export const COMMERCE_COLLECTION_CHANGED = 'Crombolo.CommerceCollectionChanged'
/**
 * A shop may answer with the old product for a while after its notice: Shopify did for up
 * to 20 seconds. What was read in that time is dropped by a second look.
 */
export const COMMERCE_LOOK_AGAIN_MS = 30_000
const DELIVERY_PREFIX = 'crombolo:commerce-delivery:'
const DELIVERY_KEPT_MS = 24 * 60 * 60_000
const BODY_LIMIT = 1024 * 1024

export interface CommerceWebhookDeps {
  db: Db
  commerce: CommerceConnector | null
  cache: CommerceCache | null
  /** The shop's handles, read again for what a notice names (story 570). */
  handles?: CommerceHandleIndex | null
  nodeId: string
  /** The event outbox has work: dispatch it now rather than at the next tick. */
  dispatch?: () => void
}

const answer = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** What a webhook event carries of the item: its id, handle and purge tags. */
export interface CommerceEventFacts {
  kind: CommerceRef['kind']
  id: string | null
  handle: string | null
  tags: string[]
}

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Buffer.from(bytes).toString('hex')
}

/** Records the delivery; false when it was recorded within the day already. */
async function firstDelivery(db: Db, deliveryId: string): Promise<boolean> {
  const now = new Date()
  await db.q
    .deleteFrom('key_value')
    .where('key', 'like', `${DELIVERY_PREFIX}%`)
    .where('update_date', '<', DbDate.toDb(new Date(now.getTime() - DELIVERY_KEPT_MS)))
    .execute()
  const inserted = await db.q
    .insertInto('key_value')
    .values({
      key: `${DELIVERY_PREFIX}${await digest(deliveryId)}`,
      value: null,
      update_date: DbDate.toDb(now),
    })
    .onConflict((oc) => oc.column('key').doNothing())
    .returning('key')
    .execute()
  return inserted.length > 0
}

export async function handleCommerceWebhook(
  request: Request,
  deps: CommerceWebhookDeps,
): Promise<Response> {
  if (!deps.commerce) return new Response('Not Found', { status: 404 })
  if (request.method !== 'POST')
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } })
  const body = await request.text()
  if (body.length > BODY_LIMIT) return answer(413, { message: 'The notice is too large.' })
  let notice: Awaited<ReturnType<CommerceConnector['verifyWebhook']>>
  try {
    notice = await deps.commerce.verifyWebhook(
      { headers: request.headers, body },
      { signal: request.signal },
    )
  } catch (error) {
    log.warning('A webhook from {platform} could not be checked: {error}', {
      platform: deps.commerce.name,
      error,
    })
    return answer(503, { message: 'The notice could not be checked. Send it again.' })
  }
  if (!notice) return answer(401, { message: 'The signature does not hold.' })
  if (notice.topic)
    await stampCommerceArrival(deps.db, notice.topic).catch((error: unknown) =>
      log.warning('A webhook arrival could not be noted: {error}', { error }),
    )
  const items = notice.items
  const tagsOf = new Map(items.map((item) => [item, deps.cache?.expire([item]) ?? []]))
  const repeat = await deps.db.transaction(async (tx) => {
    if (notice.deliveryId && !(await firstDelivery(tx, notice.deliveryId))) return true
    if (items.length === 0) return false
    await appendCacheInstruction(tx, {
      kind: 'commerce',
      payload: { items },
      by: deps.nodeId,
    })
    const events = new ContentEventRepository(tx)
    const now = new Date()
    for (const item of items) {
      const facts: CommerceEventFacts = {
        kind: item.kind,
        id: item.id ?? null,
        handle: item.handle ?? null,
        tags: tagsOf.get(item) ?? [],
      }
      const alias =
        item.kind === 'collection' ? COMMERCE_COLLECTION_CHANGED : COMMERCE_PRODUCT_CHANGED
      const event = {
        kind:
          item.kind === 'collection' ? 'commerce-collection-changed' : 'commerce-product-changed',
        entityType: item.kind === 'collection' ? 'CommerceCollection' : 'CommerceProduct',
        entityKey: null,
        facts: {
          v: 1,
          webhook: { alias, key: item.id ?? item.handle ?? '', commerce: facts },
        },
        actor: { kind: 'system', name: deps.commerce?.name ?? '', userKey: null },
      }
      await events.record(event, now)
      await events.record(
        { ...event, facts: { ...event.facts, lookAgain: item } },
        now,
        new Date(now.getTime() + COMMERCE_LOOK_AGAIN_MS),
      )
    }
    return false
  })
  if (repeat) return answer(200, { repeat: true })
  if (items.length > 0) deps.dispatch?.()
  // Not waited for: the shop is answered at once, and a failed read is caught up daily.
  if (items.length > 0 && deps.handles)
    void deps.handles
      .noticed(items)
      .catch((error: unknown) =>
        log.warning("The shop's handles could not be read again: {error}", { error }),
      )
  return answer(200, { items: items.length })
}
