/** Story 1272: what a workspace moved or made under a page keeps that page's access once Main bins or deletes it. */
import { describe, expect, test } from 'bun:test'
import { asOutside } from '@crombolo/core'
import { placeAbove } from '../packages/data/src/repositories/workspace-lost-places.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const closedAt = (id: string) => ({
  permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id }, verbs: [] }],
})

/** Home/(Upper/Target, Elsewhere, Below/Deep) in Main; the workspace moved Below into Target. */
async function site() {
  const s = await workspaceSite()
  const make = (name: string, parent: string | null) => s.make('document', name, parent)
  const home = await make('Home', null)
  const upper = await make('Upper', home)
  const target = await make('Target', upper)
  const elsewhere = await make('Elsewhere', home)
  const below = await make('Below', home)
  const deep = await make('Deep', below)
  const own = await s.workspace('Own')
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(s.h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  const move = (key: string, to: string) =>
    ok('PUT', `${V1}/document/${key}/move`, { target: { id: to } }, own)
  const bin = (key: string) => ok('PUT', `${V1}/document/${key}/move-to-recycle-bin`, {})
  const forGood = async (key: string) => {
    await bin(key)
    await ok('DELETE', `${V1}/recycle-bin/document/${key}`)
  }
  await move(below, target)
  /** What somebody is answered for Below and Deep in the workspace. */
  const reads = async (who: Awaited<ReturnType<typeof s.person>>, workspace: string | null = own) =>
    Promise.all(
      [below, deep].map((key) =>
        s.status(who, 'GET', `${V1}/document/${key}`, undefined, workspace ?? undefined),
      ),
    )
  return { ...s, home, upper, target, elsewhere, below, deep, own, ok, move, bin, forGood, reads }
}
type Site = Awaited<ReturnType<typeof site>>

const CLOSED = [403, 403]
const OPEN = [200, 200]

describe(`the access of a page Main has deleted for good (${dialectUnderTest}, story 1272)`, () => {
  const DELETED: Array<[string, (s: Site) => string, (s: Site) => Promise<void>]> = [
    ['the page itself', (s) => s.target, (s) => s.forGood(s.target)],
    ['a page above it, still there', (s) => s.upper, (s) => s.forGood(s.target)],
    ['a page above it, deleted with it', (s) => s.upper, (s) => s.forGood(s.upper)],
    [
      'the page itself, the bin emptied',
      (s) => s.target,
      async (s) => {
        await s.bin(s.target)
        await s.ok('DELETE', `${V1}/recycle-bin/document`)
      },
    ],
  ]
  for (const [what, closed, remove] of DELETED)
    test(`holds for what was moved under it: closed at ${what}`, async () => {
      const s = await site()
      const who = await s.person('held', [s.own], closedAt(closed(s)))
      const free = await s.person('free', [s.own])
      expect(await s.reads(who)).toEqual(CLOSED)
      await remove(s)
      expect(await s.reads(who)).toEqual(CLOSED)
      expect(await s.reads(free)).toEqual(OPEN)
      // In Main it never was there.
      expect(await s.reads(who, null)).toEqual(OPEN)
    }, 60_000)

  test('holds through another page the workspace had moved there', async () => {
    const s = await site()
    const middle = await s.make('document', 'Middle', s.home)
    await s.move(middle, s.target)
    await s.move(s.below, middle)
    const who = await s.person('held', [s.own], closedAt(s.target))
    await s.forGood(s.target)
    expect(await s.reads(who)).toEqual(CLOSED)
  }, 60_000)

  test('takes nothing from who could open it while the page was in the bin', async () => {
    const s = await site()
    const who = await s.person('starts', [s.own], s.startingAt('document', s.home))
    expect(await s.reads(who)).toEqual(OPEN)
    await s.bin(s.target)
    expect(await s.reads(who)).toEqual(OPEN)
    await s.ok('DELETE', `${V1}/recycle-bin/document/${s.target}`)
    expect(await s.reads(who)).toEqual(OPEN)
  }, 60_000)

  test('ends as it is moved again, and it is published there', async () => {
    const s = await site()
    const who = await s.person('held', [s.own], closedAt(s.target))
    await s.forGood(s.target)
    const publish = (more = {}) =>
      s.send(s.h, 'POST', `${WORKSPACES}/${s.own}/publish`, { accept: ['page-deleted'], ...more })
    // What `workspace publish --dry-run` says, and how somebody finds one from before the upgrade.
    for (const more of [{ rehearse: true }, {}]) {
      const refused = await publish(more)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('where it was moved to is no longer in Main')
    }
    expect(await s.reads(who)).toEqual(CLOSED)
    await s.move(s.below, s.elsewhere)
    expect(await s.reads(who)).toEqual(OPEN)
    const other = await s.person('other', [s.own], closedAt(s.elsewhere))
    expect(await s.reads(other)).toEqual(CLOSED)
    expect((await publish()).status).toBe(200)
    expect(await s.reads(who, null)).toEqual(OPEN)
    expect(await s.reads(other, null)).toEqual(CLOSED)
  }, 60_000)

  test('ends as the move is undone', async () => {
    const s = await site()
    const who = await s.person('held', [s.own], closedAt(s.target))
    await s.forGood(s.target)
    await s.ok('DELETE', `${WORKSPACES}/${s.own}/changes`, { page: s.below })
    expect(await s.reads(who)).toEqual(OPEN)
  }, 60_000)
})

describe(`the access of what was made in a page Main has done away with (${dialectUnderTest}, story 1272)`, () => {
  /** A page made in Target, one below it, and a copy made there, in the workspace. */
  const madeIn = async (s: Site) => {
    const made = await s.make('document', 'Made', s.target, s.own)
    const child = await s.make('document', 'Child', made, s.own)
    const copied = await s.send(
      s.h,
      'POST',
      `${V1}/document/${s.elsewhere}/copy`,
      { target: { id: s.target }, relateToOriginal: false, includeDescendants: false },
      s.own,
    )
    expect(copied.status, await copied.clone().text()).toBe(201)
    const copy = copied.headers.get('umb-generated-resource') as string
    const reads = (who: Awaited<ReturnType<typeof s.person>>) =>
      Promise.all(
        [made, child, copy].map((key) =>
          s.status(who, 'GET', `${V1}/document/${key}`, undefined, s.own),
        ),
      )
    return { made, reads }
  }
  const SHUT = [403, 403, 403]
  const FREE = [200, 200, 200]

  for (const [what, closed, gone] of [
    ['the page itself', (s: Site) => s.target, (s: Site) => s.target],
    ['a page above it, still there', (s: Site) => s.upper, (s: Site) => s.target],
    ['a page above it, gone with it', (s: Site) => s.upper, (s: Site) => s.upper],
  ] as const)
    test(`holds in the bin and after it: closed at ${what}`, async () => {
      const s = await site()
      const { made, reads } = await madeIn(s)
      const who = await s.person('held', [s.own], closedAt(closed(s)))
      const free = await s.person('free', [s.own])
      expect(await reads(who)).toEqual(SHUT)
      await s.bin(gone(s))
      expect(await reads(who)).toEqual(SHUT)
      expect(await reads(free)).toEqual(FREE)
      await s.ok('DELETE', `${V1}/recycle-bin/document/${gone(s)}`)
      expect(await reads(who)).toEqual(SHUT)
      expect(await reads(free)).toEqual(FREE)
      const values = `${WORKSPACES}/${s.own}/changes/diff?page=${made}`
      expect(await s.status(who, 'GET', values, undefined, s.own)).toBe(403)
      expect(await s.status(free, 'GET', values, undefined, s.own)).toBe(200)
      // Moved to the top level, it goes by where it is.
      await s.ok('PUT', `${V1}/document/${made}/move`, { target: null }, s.own)
      expect((await reads(who)).slice(0, 2)).toEqual([200, 200])
    }, 60_000)

  test('comes back with the page', async () => {
    const s = await site()
    const { reads } = await madeIn(s)
    const who = await s.person('held', [s.own], closedAt(s.target))
    await s.bin(s.target)
    await s.ok('PUT', `${V1}/recycle-bin/document/${s.target}/restore`, {
      target: { id: s.upper },
    })
    expect(await reads(who)).toEqual(SHUT)
  }, 60_000)

  test('holds where the workspace deletes the page and Main has it back', async () => {
    const s = await site()
    const { reads } = await madeIn(s)
    const who = await s.person('held', [s.own], closedAt(s.target))
    await s.ok('PUT', `${V1}/document/${s.target}/move-to-recycle-bin`, {}, s.own)
    const before = await reads(who)
    await s.bin(s.target)
    await s.ok('PUT', `${V1}/recycle-bin/document/${s.target}/restore`, {
      target: { id: s.upper },
    })
    expect(before).not.toContain(200)
    expect(await reads(who)).not.toContain(200)
    await s.forGood(s.target)
    expect(await reads(who)).not.toContain(200)
  }, 60_000)

  for (const kind of ['media', 'element'] as const)
    test(`${kind}: made in a folder outside somebody's start, it stays outside`, async () => {
      const s = await site()
      const [away, start] = [await s.folder(kind, 'Away'), await s.folder(kind, 'Start')]
      const made = await s.make(kind, 'Made', away, s.own)
      const who = await s.person('elsewhere', [s.own], s.startingAt(kind, start))
      const read = () => s.status(who, 'GET', `${V1}/${kind}/${made}`, undefined, s.own)
      const at = kind === 'media' ? 'media' : 'element/folder'
      expect(await read()).toBe(403)
      await s.ok('PUT', `${V1}/${at}/${away}/move-to-recycle-bin`, {})
      expect(await read()).toBe(403)
      await s.ok('DELETE', `${V1}/recycle-bin/${at}/${away}`)
      expect(await read()).toBe(403)
      expect(await s.status(s.h, 'GET', `${V1}/${kind}/${made}`, undefined, s.own)).toBe(200)
    }, 60_000)
})

describe('what an item is in, by its chain', () => {
  const CASES: Array<[string, string[], string[]]> = [
    ['at the top', ['c'], []],
    ['in others', ['a', 'b', 'c'], ['a', 'b']],
    ['in one no start reaches it through', [asOutside('a'), 'b', 'c'], ['a', 'b']],
    ['not in the chain', ['a', 'b'], []],
  ]
  const key = (letter: string) => `${letter.repeat(8)}-0000-4000-8000-000000000000`
  const keys = (chain: string[]) =>
    chain.map((each) => each.replace(/[abc]$/, (letter) => key(letter)))
  for (const [what, chain, above] of CASES)
    test(what, () => expect(placeAbove(keys(chain), key('c'))).toEqual(keys(above)))
})
