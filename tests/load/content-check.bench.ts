/**
 * Story 940: `content check` over a large site, how long it takes, what it holds in memory and how
 * long a save made meanwhile waits. Part of `bun run test:bench`, at 2,000 items;
 * CROMBOLO_BENCH_CHECK_ITEMS sets another number. docs/testing.md, "Large-site budgets".
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ComponentRepository,
  ContentTypeRepository,
  connect,
  type Db,
  DocumentRepository,
  NodeRepository,
} from '@crombolo/data'
import { damageOf } from '@crombolo/server/content-commands'
import { contentSite } from '../support/content-site.ts'
import { damage } from '../support/damage.ts'
import { dialectUnderTest } from '../support/db.ts'

const ITEMS = Number(Bun.env.CROMBOLO_BENCH_CHECK_ITEMS ?? 2_000)
const BELOW = 50
/** What a save may wait for the check, in milliseconds, on a noisy runner too. */
const WAIT = 2_000

let site: Awaited<ReturnType<typeof contentSite>>
let dir: string
let docs: DocumentRepository
let first: string
let last: string
/** The site's database with no server on it, whose cache and search would build meanwhile. */
let alone: Db

beforeAll(async () => {
  dir = mkdtempSync(join(process.cwd(), 'output', 'content-check-'))
  site = await contentSite({
    sqliteFile: join(dir, 'site.sqlite'),
    mediaDir: join(dir, 'media'),
  })
  const { db, schema, config } = site.h.server
  docs = new DocumentRepository(db, { nodeState: schema.nodeState, nodeId: config.nodeId })
  const contentTypeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = (await new ComponentRepository(db).byAlias('contentPage'))?.key as string
  const started = performance.now()
  let parentKey: string | null = null
  for (let n = 0; n < ITEMS; n++) {
    const value = (alias: string, of: unknown) => ({
      alias,
      culture: null,
      segment: null,
      value: of,
    })
    const { key } = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey,
      componentKey,
      parentKey: n % BELOW === 0 ? null : parentKey,
      variants: [{ culture: null, segment: null, name: `Page ${n}` }],
      values: [
        value('title', `Page ${n}`),
        ...(first ? [value('related', `umb://document/${first.replaceAll('-', '')}`)] : []),
        value('body', {
          markup: `<p>${`About page ${n}. `.repeat(20)}</p>`,
          blocks: { layout: {}, contentData: [], settingsData: [], expose: [] },
        }),
      ],
    })
    await docs.publish(key, ['*'])
    first ??= key
    last = key
    if (n % BELOW === 0) parentKey = key
    if (n % 5_000 === 4_999) console.log(`  ${n + 1} items`)
  }
  console.log(
    `  made ${ITEMS} items on ${dialectUnderTest} in ${((performance.now() - started) / 1000).toFixed(0)} s`,
  )
  await site.h.db.close()
  alone = await connect({ dialect: config.dialect, file: config.sqliteFile })
}, 9_000_000)

afterAll(async () => {
  await alone?.close()
  await site.close()
  rmSync(dir, { recursive: true, force: true })
})

test(`${ITEMS} items are checked in slices, beside whoever saves`, async () => {
  const { config } = site.h.server
  const db = alone
  const heap = () => process.memoryUsage().heapUsed / 1_048_576
  Bun.gc(true)
  const before = heap()
  let peak = before
  let done = false
  const waits: number[] = []
  const saving = (async () => {
    const node = await new NodeRepository(db).byKey(first)
    while (!done) {
      // From when it was due, so that a thread the check holds counts too.
      const started = performance.now() + 50
      await Bun.sleep(50)
      await db.transaction(async (tx) => {
        await tx.q
          .updateTable('node')
          .set({ text: `Saved ${waits.length}` })
          .where('id', '=', node?.id as number)
          .execute()
      })
      waits.push(performance.now() - started)
      peak = Math.max(peak, heap())
    }
  })()
  const started = performance.now()
  const { findings } = await damageOf(db, config)
  const took = performance.now() - started
  done = true
  await saving
  const slowest = Math.max(...waits)
  const [p95] = [...waits].sort((a, b) => b - a).slice(Math.floor(waits.length / 20))
  console.log(
    `  checked ${ITEMS} items on ${dialectUnderTest} in ${(took / 1000).toFixed(1)} s; the heap grew by at most ${(peak - before).toFixed(0)} MB; ${waits.length} saves meanwhile, 95% within ${p95?.toFixed(0)} ms and the slowest ${slowest.toFixed(0)} ms`,
  )
  expect(findings).toEqual([])
  expect(slowest).toBeLessThan(WAIT)

  // That it said nothing was not for want of reading: the last item, and one every other names.
  const nodes = new NodeRepository(db)
  const [head, tail] = [await nodes.byKey(first), await nodes.byKey(last)]
  await damage(
    db,
    `UPDATE node SET level = 9 WHERE id = ${tail?.id}`,
    `UPDATE node SET unique_id = '${crypto.randomUUID()}' WHERE id = ${head?.id}`,
  )
  const found = (await damageOf(db, config)).findings.map(({ kind }) => kind)
  expect(found.filter((kind) => kind === 'wrong-place')).toHaveLength(1)
  expect(found.filter((kind) => kind === 'reference-gone')).toHaveLength(ITEMS - 1)
}, 3_600_000)
