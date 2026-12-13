/**
 * What Settings, Commerce answers (story 574): whether the shop answers, its API
 * version, the notices it sends and when each last arrived, the hour's failed
 * calls, the pages holding a product or collection that is gone, a draft or not on
 * the storefront, and which pages hold an item. Kept in `key_value`, so every node
 * says the same. docs/commerce.md, "In the back office".
 */
import type {
  CommerceAbout,
  CommerceConnector,
  CommerceItem,
  CommerceRef,
  CommerceWebhooks,
} from '@crombolo/core'
import {
  addCommerceFailures,
  type CommerceFailure,
  type CommerceFailureMinute,
  type CommerceHolder,
  CommerceReferenceRepository,
  commerceArrivals,
  commerceFailures,
  commerceRefKey,
  type Db,
  failureMinute,
  keepCommerceAnswer,
  keptCommerceAnswer,
} from '@crombolo/data'
import { COMMERCE_WEBHOOK_PATH } from './commerce-webhooks.ts'
import { logger } from './logging.ts'

const log = logger('Commerce')

/** How long the shop's own answers on the screen are kept. */
export const COMMERCE_KEPT_MS = 5 * 60_000
const ITEMS_BATCH = 100

/**
 * Failed calls, counted in memory and written at most every few seconds, each node to
 * its own row for the minute, so a busy failing shop is not a write per call.
 */
export class CommerceFailureRecorder {
  readonly #db: Db
  readonly #node: string
  readonly #now: () => Date
  readonly #flushMs: number
  #pending = new Map<string, CommerceFailureMinute>()
  #timer: ReturnType<typeof setInterval> | undefined
  #flushing: Promise<void> = Promise.resolve()

  constructor(db: Db, node: string, options: { now?: () => Date; flushMs?: number } = {}) {
    this.#db = db
    this.#node = node
    this.#now = options.now ?? (() => new Date())
    this.#flushMs = options.flushMs ?? 5000
  }

  failed(failure: { call: string; message: string }): void {
    const at = this.#now()
    const minute = failureMinute(at)
    const held = this.#pending.get(minute) ?? { count: 0 }
    const last: CommerceFailure = { ...failure, at: at.toISOString() }
    this.#pending.set(minute, { count: held.count + 1, last })
    if (!this.#timer) {
      this.#timer = setInterval(() => void this.flush(), this.#flushMs)
      this.#timer.unref?.()
    }
  }

  /** Writes what is held; a failure to write is logged and the counts dropped. */
  flush(): Promise<void> {
    const pending = this.#pending
    this.#pending = new Map()
    if (pending.size === 0) {
      clearInterval(this.#timer)
      this.#timer = undefined
      return this.#flushing
    }
    this.#flushing = this.#flushing.then(async () => {
      try {
        for (const [minute, counted] of pending)
          await addCommerceFailures(this.#db, this.#node, minute, counted)
      } catch (error) {
        log.warning('The shop’s failed calls could not be noted: {error}', { error })
      }
    })
    return this.#flushing
  }

  async stop(): Promise<void> {
    clearInterval(this.#timer)
    this.#timer = undefined
    await this.flush()
  }
}

export interface CommerceWebhookStatus {
  topic: string
  /** Whether the shop sends it; null when the shop cannot say. */
  subscribed: boolean | null
  /** Where the shop sends it, when that is not this site. */
  elsewhere?: string
  /** ISO time it last arrived. */
  lastArrival?: string
}

export interface CommerceStatus {
  named: boolean
  platform?: string
  answering?: boolean
  version?: string
  served?: string
  supportedUntil?: string
  webhooks?: CommerceWebhookStatus[]
  failures?: { count: number; last?: CommerceFailure }
  /** The address the shop's notices are sent to, when this site's is known. */
  address?: string | null
  /** Whether the shop can be asked to send its notices. */
  canSubscribe?: boolean
}

/** Where the shop sends its notices to reach this site, or null when the address is unknown. */
export const commerceWebhookAddress = (applicationUrl: string | undefined): string | null => {
  const base = (applicationUrl ?? '').trim().replace(/\/+$/, '')
  return /^https?:\/\/[^/]/.test(base) ? `${base}${COMMERCE_WEBHOOK_PATH}` : null
}

const fresh = (at: string, now: Date) => now.getTime() - new Date(at).getTime() < COMMERCE_KEPT_MS

/** An answer the shop gave within five minutes, else asked again and kept. */
async function kept<T>(
  db: Db,
  name: string,
  ask: () => Promise<T>,
  again = false,
  now = new Date(),
): Promise<T> {
  const held = again ? null : await keptCommerceAnswer<T>(db, name)
  if (held && fresh(held.at, now)) return held.value
  const value = await ask()
  await keepCommerceAnswer(db, name, value, now)
  return value
}

export async function forgetCommerceAnswer(db: Db, name: string): Promise<void> {
  await keepCommerceAnswer(db, name, null, new Date(0))
}

export async function commerceStatus(
  db: Db,
  connector: CommerceConnector | null,
  applicationUrl: string | undefined,
): Promise<CommerceStatus> {
  if (!connector) return { named: false }
  const signal = () => AbortSignal.timeout(10_000)
  let answering = true
  let about: CommerceAbout | null = null
  try {
    if (connector.about) about = await connector.about({ signal: signal() })
    else
      await connector.handles(
        'product',
        { first: 1 },
        { context: { culture: '' }, signal: signal() },
      )
  } catch {
    answering = false
  }
  let webhooks: CommerceWebhooks | null = null
  if (answering && connector.webhooks)
    try {
      webhooks = await kept(db, 'webhooks', () =>
        (connector.webhooks as NonNullable<CommerceConnector['webhooks']>)({ signal: signal() }),
      )
    } catch {
      webhooks = null
    }
  const address = commerceWebhookAddress(applicationUrl)
  const arrivals = await commerceArrivals(db)
  const topics = [
    ...new Set([
      ...(webhooks?.needed ?? []),
      ...(webhooks?.subscribed.map((s) => s.topic) ?? []),
      ...Object.keys(arrivals),
    ]),
  ]
  const statuses = topics.map((topic): CommerceWebhookStatus => {
    const sent = webhooks?.subscribed.filter((s) => s.topic === topic) ?? []
    const here = sent.some((s) => address !== null && s.address === address)
    const elsewhere = !here ? sent[0]?.address : undefined
    return {
      topic,
      subscribed: webhooks ? here || (address === null && sent.length > 0) : null,
      ...(elsewhere && address !== null ? { elsewhere } : {}),
      ...(arrivals[topic] ? { lastArrival: arrivals[topic] } : {}),
    }
  })
  return {
    named: true,
    platform: connector.name,
    answering,
    ...(about?.version ? { version: about.version } : {}),
    ...(about?.served && about.served !== about.version ? { served: about.served } : {}),
    ...(about?.supportedUntil ? { supportedUntil: about.supportedUntil } : {}),
    webhooks: statuses,
    failures: await commerceFailures(db),
    address,
    canSubscribe: typeof connector.subscribeWebhooks === 'function',
  }
}

export interface CommercePageRef {
  key: string
  name: string | null
}

export interface CommerceProblem {
  page: CommercePageRef
  ref: CommerceRef
  /** `gone`: the shop no longer has it; `draft` or `unlisted` as the picker says. */
  problem: 'gone' | 'draft' | 'unlisted'
  title?: string
}

export interface CommerceInUse {
  ref: CommerceRef
  title?: string
  status: 'active' | 'draft' | 'unlisted' | 'gone'
  pages: CommercePageRef[]
}

export interface CommerceReferences {
  /** ISO time the shop was asked. */
  checked: string
  problems: CommerceProblem[]
  inUse: CommerceInUse[]
}

/** Every item the pages hold asked of the shop in batches, and what is wrong with each. */
export async function commerceReferences(
  db: Db,
  connector: CommerceConnector,
  options: { again?: boolean; now?: Date } = {},
): Promise<CommerceReferences> {
  const now = options.now ?? new Date()
  return kept(
    db,
    'references',
    async () => {
      const holders = await new CommerceReferenceRepository(db).holders()
      const refs = new Map<string, CommerceRef>()
      for (const holder of holders)
        for (const ref of holder.refs) refs.set(commerceRefKey(ref), ref)
      const found = new Map<string, CommerceItem>()
      const list = [...refs.values()]
      for (let i = 0; i < list.length; i += ITEMS_BATCH) {
        const batch = list.slice(i, i + ITEMS_BATCH)
        const items = await connector.items(batch, {
          context: { culture: '' },
          signal: AbortSignal.timeout(30_000),
        })
        for (const ref of batch) {
          const item =
            items.find(
              (it) =>
                it.kind === ref.kind &&
                ((ref.id !== undefined && it.id === ref.id) ||
                  (!ref.id && it.handle === ref.handle)),
            ) ?? items.find((it) => it.kind === ref.kind && it.handle === ref.handle)
          if (item) found.set(commerceRefKey(ref), item)
        }
      }
      const page = (h: CommerceHolder): CommercePageRef => ({ key: h.key, name: h.name })
      const problems: CommerceProblem[] = []
      for (const holder of holders)
        for (const ref of holder.refs) {
          const item = found.get(commerceRefKey(ref))
          if (item?.status === 'active') continue
          problems.push({
            page: page(holder),
            ref,
            problem: item ? (item.status as 'draft' | 'unlisted') : 'gone',
            ...(item ? { title: item.title } : {}),
          })
        }
      const inUse = [...refs.entries()].map(([key, ref]): CommerceInUse => {
        const item = found.get(key)
        return {
          ref,
          ...(item ? { title: item.title } : {}),
          status: item?.status ?? 'gone',
          pages: holders.filter((h) => h.refs.some((r) => commerceRefKey(r) === key)).map(page),
        }
      })
      inUse.sort((a, b) =>
        (a.title ?? a.ref.handle ?? '').localeCompare(b.title ?? b.ref.handle ?? ''),
      )
      return { checked: now.toISOString(), problems, inUse }
    },
    options.again ?? false,
    now,
  )
}

/** The pages holding each item, for the picker's "Used on". */
export async function commerceUsedOn(
  db: Db,
  refs: readonly CommerceRef[],
): Promise<Array<{ ref: CommerceRef; pages: CommercePageRef[] }>> {
  const used = await new CommerceReferenceRepository(db).usedOn(refs)
  return refs.map((ref) => ({
    ref,
    pages: (used.get(commerceRefKey(ref)) ?? []).map((h) => ({ key: h.key, name: h.name })),
  }))
}
