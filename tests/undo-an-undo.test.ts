/**
 * Story 957: a change undone, put back and undone again, any number of times: it is marked as
 * standing exactly when its content is here, and what an import left for the next one is with it.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  ChangeRepository,
  ChangeSourceRepository,
  DocumentRepository,
  NodeRepository,
  TransferRunRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { twoCopies } from './support/two-copies.ts'
import { undo, undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

let s: OperationsSite

type Undo = (id: string) => Promise<string>
const inTheBackOffice: Undo = async (id) => (await undone(s.h, id)).revertId
const asSiteRevert: Undo = async (id) => {
  const done = await revertRun(s.db, id, { nodeId: 'test', mayOpen: 'everyone' })
  expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
  return done.runId as string
}

const statusOf = async (id: string) => (await new TransferRunRepository(s.db).byId(id))?.status

/** The site as it is read: its pages in their places, what is served, their addresses and the bin. */
async function look() {
  // As a server learns of what a command did.
  await s.h.server.poll()
  const pages = await s.seen('document')
  const urls: Record<string, unknown> = {}
  for (const { key } of pages) {
    const [found] = await s.read<Array<{ urlInfos: unknown }>>(`/document/urls?id=${key}`)
    urls[key] = found?.urlInfos
  }
  return {
    pages,
    urls,
    served: Object.fromEntries(
      Object.entries(await s.standing())
        .filter(([key]) => pages.some((page) => page.key === key))
        .map(([key, { served }]) => [key, served]),
    ),
    bin: (await s.binned('document')).toSorted(),
    elements: await s.seen('element'),
    media: await s.seen('media'),
  }
}

/** What each import left for the next to compare with. */
const applied = async () =>
  (
    await s.db.q
      .selectFrom('content_applied')
      .select(['node_key', 'run_id', 'state', 'previous_run_id', 'previous_state'])
      .orderBy('node_key')
      .execute()
  ).map((row) => ({ ...row }))

async function page(what: string, parent: string | null = null) {
  const key = await s.make('document', s.fresh(what), parent)
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}

/** What the site exports of a page, named otherwise, beside a page it has not. */
async function bundleOf(key: string, name: string): Promise<ContentSet> {
  const node = await new NodeRepository(s.db).byKey(key)
  const { set } = await exportBundle(s.db, {
    roots: node ? [node] : [],
    asGiven: [key],
    descendants: false,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  } as Parameters<typeof exportBundle>[1])
  const named = (one: ContentSet['nodes'][number], called: string) => ({
    ...one,
    variants: one.variants.map((v) => ({ ...v, name: called })),
  })
  const [own] = set.nodes
  if (!own) throw new Error('nothing exported')
  return {
    ...set,
    manifest: { ...set.manifest, id: crypto.randomUUID() },
    nodes: [named(own, name), { ...named(own, `${name} beside`), key: crypto.randomUUID() }],
  } as ContentSet
}
async function imported(key: string) {
  const set = await bundleOf(key, s.fresh('Imported'))
  const { runId, check } = await importBundle(s.db, set, {
    resolveAll: 'take-bundle',
    publish: true,
  })
  expect(runId, JSON.stringify(check.findings)).toBeDefined()
  return { id: runId as string, bundleId: set.manifest.id }
}

/** Undoes the change, then each undo, and holds the site and the record to one another. */
async function thereAndBack(
  id: string,
  { before, after }: Record<'before' | 'after', Awaited<ReturnType<typeof look>>>,
  undos: readonly Undo[],
  also: (stands: boolean) => Promise<void> = async () => {},
) {
  const marked = undos.every((undo) => undo === asSiteRevert)
  let last = id
  // Undone, what it made waits in the recycle bin: there from the first undo on.
  let undone: Awaited<ReturnType<typeof look>> | undefined
  for (const [n, undo] of undos.entries()) {
    last = await undo(last)
    const stands = n % 2 === 1
    const step = `undo ${n + 1}`
    const now = await look()
    undone ??= { ...before, bin: now.bin }
    expect(now, step).toEqual(stands ? after : undone)
    // An undo that is published leaves the first change as it was, and is named beside it.
    if (marked) expect(await statusOf(id), step).toBe(stands ? 'applied' : 'reverted')
    expect(await statusOf(last), step).toBe('applied')
    await also(stands)
  }
}

describe(`undoing an undo (${dialectUnderTest}, story 957)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const [how, undos] of [
    ['in the back office', [inTheBackOffice, inTheBackOffice, inTheBackOffice, inTheBackOffice]],
    ['as `site revert` does', [asSiteRevert, asSiteRevert, asSiteRevert, asSiteRevert]],
    // What `site revert` made is undone by it alone.
    ['by one after the other', [inTheBackOffice, inTheBackOffice, asSiteRevert, asSiteRevert]],
  ] as const) {
    test(`a publish is standing exactly when its content is here, ${how}`, async () => {
      const [changed, going] = [await page('Changed'), await page('Going')]
      await page('Below', going)
      const name = (await s.standing())[going]?.name as string
      const before = await look()
      const here = await s.opened()
      await s.change('document', changed, s.fresh('Newer'), here)
      await s.make('document', s.fresh('Made'), null, here)
      await s.ok('PUT', `/document/${going}/move-to-recycle-bin`, undefined, here)
      // One made with the name of the one that goes: neither is to give it up.
      await s.make('document', name, null, here)
      await s.publishing(here)
      const id = (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
      const after = await look()
      // As a change taken from another site is held.
      const key = crypto.randomUUID()
      const changes = new ChangeRepository(s.db)
      await changes.applied({ key, name: null }, id)
      await thereAndBack(id, { before, after }, undos, async (stands) => {
        const { undone, undoneBy } = await s.read<{ undone?: object; undoneBy?: object }>(
          `${CHANGES}/${id}`,
        )
        expect((undone ?? undoneBy) !== undefined).toBe(!stands)
        if (undos.every((undo) => undo === asSiteRevert))
          expect((await changes.held([key])).has(key)).toBe(stands)
      })
    })

    // An import is undone by `site revert` alone.
    if (!undos.every((undo) => undo === asSiteRevert)) continue
    test(`an import is the last standing one exactly when its content is here, ${how}`, async () => {
      const runs = new TransferRunRepository(s.db)
      const key = await page('Held')
      const first = await imported(key)
      const [before, left] = [await look(), await applied()]
      const second = await imported(key)
      const [after, leftAfter] = [await look(), await applied()]
      await thereAndBack(second.id, { before, after }, undos, async (stands) => {
        expect((await runs.lastStanding())?.id).toBe(stands ? second.id : first.id)
        expect((await runs.appliedFor(second.bundleId))?.id).toBe(stands ? second.id : undefined)
        expect(await applied()).toEqual(stands ? leftAfter : left)
      })
    })
  }

  test('each names the other, for as long as the undo stands', async () => {
    const key = await page('Named')
    const here = await s.opened()
    await s.change('document', key, s.fresh('Newer'), here)
    await s.publishing(here)
    const id = (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
    type Named = { id: string; name: string }
    const said = (one: string) =>
      s.read<{ stands: string; name: string; undoes?: Named; undoneBy?: Named }>(
        `${CHANGES}/${one}`,
      )
    const { name } = await said(id)
    const first = await inTheBackOffice(id)
    expect(await said(id)).toMatchObject({
      stands: 'published',
      undoneBy: { id: first, name: `Revert of ${name}` },
    })
    expect(await said(first)).toMatchObject({ undoes: { id, name } })
    const second = await inTheBackOffice(first)
    expect((await said(id)).undoneBy).toBeUndefined()
    expect(await said(first)).toMatchObject({ undoneBy: { id: second } })
    const third = await inTheBackOffice(second)
    // The first undo stands again, as what took it back was itself undone.
    expect((await said(id)).undoneBy?.id).toBe(first)
    expect((await said(first)).undoneBy).toBeUndefined()
    expect((await said(third)).undoes?.id).toBe(second)
  })

  test('an undo waiting to be published says what it undoes, and marks nothing', async () => {
    const key = await page('Waiting')
    const here = await s.opened()
    await s.change('document', key, s.fresh('Newer'), here)
    await s.publishing(here)
    type Said = { id: string; undoes?: { id: string }; undoneBy?: { id: string } }
    const id = (await s.read<{ items: Said[] }>(CHANGES)).items[0]?.id as string
    const { change } = await undo(s.h, id)
    const waiting = await s.read<{ items: Array<Said & { workspaceKey: string }> }>(
      `${CHANGES}?state=open&take=200`,
    )
    expect(waiting.items.find((one) => one.workspaceKey === change?.key)?.undoes?.id).toBe(id)
    const { items } = await s.read<{ items: Said[] }>(CHANGES)
    expect(items.find((one) => one.id === id)?.undoneBy).toBeUndefined()
  })

  test('what is kept of a published undo is no change waiting, and no workspace', async () => {
    const key = await page('Kept')
    const here = await s.opened()
    await s.change('document', key, s.fresh('Newer'), here)
    await s.publishing(here)
    const id = (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
    const seen = async () => ({
      waiting: await Promise.all(
        ['open', 'scheduled', 'not-published'].map(
          async (state) =>
            (await s.read<{ total: number }>(`${CHANGES}?state=${state}&take=200&others=true`))
              .total,
        ),
      ),
      workspaces: (await new WorkspaceRepository(s.db).all())
        .filter((w) => w.state === 'open')
        .map((w) => w.key),
      staged: await s.db.q.selectFrom('change_source_staged').select('source').execute(),
    })
    const before = await seen()
    const { workspace } = await s.read<{ workspace?: { key: string } }>(
      `${CHANGES}/${await inTheBackOffice(id)}`,
    )
    const sources = new ChangeSourceRepository(s.db)
    expect(await sources.base(`undo:${id}`)).toBeDefined()
    expect(await seen()).toEqual(before)
    expect(await sources.stagedAllFrom(`undo:${id}`)).toEqual([])
    expect(await sources.base(`import:${id}`)).toBeUndefined()
    expect(before.workspaces).not.toContain(workspace?.key)
    // Its page deleted for good, each still names the other.
    const gone = await s.opened()
    await s.ok('DELETE', `/document/${key}`, undefined, gone)
    await s.publishing(gone)
    expect(await s.read(`${CHANGES}/${id}`)).toHaveProperty('undoneBy')
  })

  test('a page beneath one an import moved to the bin comes and goes with it', async () => {
    const [top, other] = [await page('Top'), await page('Other')]
    const below = await page('Below', top)
    const here = await s.opened()
    await s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)
    await s.publishing(here)
    const id = (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
    const served = async () =>
      (await new DocumentRepository(s.db).loadPublished()).map((one) => one.key)
    let last = id
    for (const back of [true, false, true, false, true]) {
      last = await asSiteRevert(last)
      const keys = await served()
      expect([keys.includes(top), keys.includes(below), keys.includes(other)]).toEqual([
        back,
        back,
        true,
      ])
    }
  })
})

// Apart, as on Postgres two sites of its own are made in the database of the one above.
describe(`an undo on two sites (${dialectUnderTest}, story 957)`, () => {
  test('taken by another site, neither says the other there', async () => {
    const copies = await twoCopies('pages')
    try {
      const { first, second } = copies
      await copies.published(async (here) =>
        first.make('document', first.fresh('Carried'), null, here),
      )
      const id = (await first.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id
      const said = async (site: OperationsSite) =>
        (
          await site.read<{ items: Array<{ undoes?: object; undoneBy?: object }> }>(
            `${CHANGES}?take=2`,
          )
        ).items.map((one) => [one.undoes !== undefined, one.undoneBy !== undefined])
      expect(await copies.take()).toMatchObject({ status: 200, conflicts: [] })
      await undone(first.h, id as string)
      expect(await copies.take()).toMatchObject({ status: 200, conflicts: [] })
      expect(await said(first)).toEqual([
        [true, false],
        [false, true],
      ])
      expect(await said(second)).toEqual([
        [false, false],
        [false, false],
      ])
    } finally {
      await copies.close()
    }
  })
})
