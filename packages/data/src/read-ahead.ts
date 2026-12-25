/**
 * Reads shared across a job that goes through many pages (story 607): what is asked for one
 * is read for a chunk of those expected, and once. docs/changes.md, "Many pages at once".
 */

import type { SchemaStateRow } from './schema-state.ts'

/** How many are read together: within either dialect's parameter limit, beside a query's others. */
const CHUNK = 400

type Domain = 'id' | 'key' | 'event' | 'value'

/**
 * Nothing held is read again, so it serves a stretch of work that does not write what it
 * reads; `forget` drops a page that was written.
 */
export class ReadAhead {
  readonly #expected = new Map<Domain, Set<unknown>>()
  readonly #held = new Map<string, Map<unknown, Promise<ReadonlyMap<unknown, unknown>>>>()
  readonly #once = new Map<string, Promise<unknown>>()

  /** What is about to be asked for, one at a time: node ids, node keys, event ids, or any value. */
  expect(domain: Domain, keys: Iterable<string | number | null | undefined>): void {
    let held = this.#expected.get(domain)
    if (!held) {
      held = new Set()
      this.#expected.set(domain, held)
    }
    for (const key of keys) if (key !== null && key !== undefined) held.add(key)
  }

  /** What `load` reads for `key`, read with the expected ones not read by it yet. */
  async one<K extends string | number, V>(
    domain: Domain,
    name: string,
    key: K,
    load: (keys: K[]) => Promise<ReadonlyMap<K, V>>,
  ): Promise<V | undefined> {
    const id = `${domain}:${name}`
    let held = this.#held.get(id)
    if (!held) {
      held = new Map()
      this.#held.set(id, held)
    }
    let found = held.get(key)
    if (!found) {
      const chunk: K[] = [key]
      for (const other of this.#expected.get(domain) ?? []) {
        if (chunk.length >= CHUNK) break
        if (other !== key && !held.has(other)) chunk.push(other as K)
      }
      found = load(chunk)
      for (const each of chunk) held.set(each, found)
    }
    return (await found).get(key) as V | undefined
  }

  /** What is held of `key` already, without reading it. */
  async peek<V>(domain: Domain, name: string, key: string | number): Promise<V | undefined> {
    return (await this.#held.get(`${domain}:${name}`)?.get(key))?.get(key) as V | undefined
  }

  /** What `load` reads, the first time `name` is asked for. */
  once<V>(name: string, load: () => Promise<V>): Promise<V> {
    let found = this.#once.get(name)
    if (!found) {
      found = load()
      this.#once.set(name, found)
    }
    return found as Promise<V>
  }

  /** A page that was written: read again, on its own, if it is asked for once more. */
  forget(domain: Domain, key: string | number): void {
    this.#expected.get(domain)?.delete(key)
    for (const [id, held] of this.#held) if (id.startsWith(`${domain}:`)) held.delete(key)
  }

  /** What a read of a page would answer, known without it. */
  hold(domain: Domain, name: string, key: string | number, value: unknown): void {
    const id = `${domain}:${name}`
    const held = this.#held.get(id) ?? new Map()
    this.#held.set(id, held.set(key, Promise.resolve(new Map([[key, value]]))))
  }

  /** What one read holds of a page, gone; its others stand. */
  forgetOf(domain: Domain, name: string, key: string | number): void {
    this.#held.get(`${domain}:${name}`)?.delete(key)
  }
}

/** What a transaction that writes many pages leaves for the end of them, to be done for all at once. */
export class PagesInHand {
  /** The schema state its writes were allowed at, whose lock is held until it commits. */
  mayWrite?: SchemaStateRow
  /** To index, by node. */
  readonly queued = new Set<number>()
  /** Whose draft may differ from what is published. */
  readonly edited = new Set<number>()
  /** Whose files may have changed, by kind. */
  readonly files = new Map<string, Set<number>>()
  /** What the other nodes are told changed. */
  readonly changed: Array<Record<string, unknown>> = []
  /** The last event written to each. */
  readonly heads = new Map<number, { id: number; name: string; userId: number | undefined }>()
  /**
   * The pages as they stood before the first was written: where each is, its type, and its
   * values until it is written. Only while nothing moves.
   */
  start?: ReadAhead
}

/** What a repository reads through. */
export interface SharedReads {
  /** What the job's pages do not change: types, languages, schema states. Kept inside its writes. */
  settled?: ReadAhead
  /** The pages themselves: for reading only, and never kept inside a write. */
  pages?: ReadAhead
  /**
   * Set when every write is inside one transaction: what it checks before writing is checked
   * once, its lock held until it commits, and what every page leaves is gathered, for the
   * job to finish before it commits.
   */
  transaction?: PagesInHand
}

/** Items in runs short enough for one query. */
export const inChunks = <T>(items: Iterable<T>, size = CHUNK): T[][] => {
  const all = [...items]
  return Array.from({ length: Math.ceil(all.length / size) }, (_, n) =>
    all.slice(n * size, (n + 1) * size),
  )
}

/** Rows by the one of their columns they were asked for by, in the order they came. */
export function grouped<R, K extends string | number>(
  rows: readonly R[],
  keyOf: (row: R) => K,
): Map<K, R[]> {
  const out = new Map<K, R[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const list = out.get(key)
    if (list) list.push(row)
    else out.set(key, [row])
  }
  return out
}
