/**
 * Content-addressed snapshots of the views tree.
 *
 * Every case here is one the design was changed to handle, so each is a claim
 * about behaviour rather than a claim about code: a component-only change is
 * picked up, a burst collapses, flapping is cheap, an oversized tree is refused
 * and a node that has loaded its budget freezes rather than growing.
 *
 * The clock is supplied, so a TTL or a coalescing window is a number this test
 * moves rather than a sleep it waits out.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  goesFrom,
  ISLANDS_DIR,
  PARTIAL_MS,
  type SnapshotLimits,
  UNUSED_MS,
  ViewSnapshots,
} from '@crombolo/render'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const view = (marker: string) => `export default function P() { return '${marker}' }\n`

function site(files: Record<string, string> = { 'homePage.tsx': view('first') }) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'snapshots-'))
  dirs.push(root)
  const sourceDir = join(root, 'components')
  for (const [name, content] of Object.entries(files)) {
    const file = join(sourceDir, name)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
  }
  return { root, sourceDir, cacheDir: join(root, '.crombolo', 'components') }
}

/** A clock the test moves, so no case waits for a real interval. */
function clock(start = 1_000_000) {
  let value = start
  return { now: () => value, advance: (ms: number) => (value += ms) }
}

async function snapshots(
  where: ReturnType<typeof site>,
  limits: Partial<SnapshotLimits> = {},
  time = clock(),
) {
  const taken = new ViewSnapshots({
    sourceDir: where.sourceDir,
    cacheDir: where.cacheDir,
    // Off by default: a test that cares about coalescing sets it.
    limits: { minSwapIntervalMs: 0, ...limits },
    now: time.now,
    link: true,
  })
  await taken.prepare()
  return { taken, time }
}

/** The gate is only consulted on a render, so this is what a render does. */
async function look(taken: ViewSnapshots, time: ReturnType<typeof clock>, ms = 10_000) {
  time.advance(ms)
  taken.directory()
  await taken.settle()
  return taken.directory()
}

describe('a views snapshot', () => {
  test('is a copy of the tree, named for its content', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'components/layout.tsx': view('l') })
    const { taken } = await snapshots(where)
    const dir = taken.directory() as string

    expect(dir.startsWith(where.cacheDir)).toBe(true)
    expect(existsSync(join(dir, 'homePage.tsx'))).toBe(true)
    // Structure preserved, or a view's own relative imports would not resolve.
    expect(existsSync(join(dir, 'components', 'layout.tsx'))).toBe(true)
    expect(taken.status().hash).toBe(dir.split('/').at(-1))
    expect(taken.status().generations).toBe(1)
  })

  test('moves when a plain module changes, since a view can import one', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'shared/dates.ts': 'export const a = 1\n' })
    const { taken, time } = await snapshots(where)
    const first = taken.directory() as string
    expect(existsSync(join(first, 'shared', 'dates.ts'))).toBe(true)

    writeFileSync(join(where.sourceDir, 'shared', 'dates.ts'), 'export const a = 2\n')
    expect(await look(taken, time)).not.toBe(first)
  })

  test('does not move while the tree does not', async () => {
    const where = site()
    const { taken, time } = await snapshots(where)
    const first = taken.directory()
    expect(await look(taken, time)).toBe(first as string)
    expect(taken.status().generations).toBe(1)
  })

  test('moves when a template changes', async () => {
    const where = site()
    const { taken, time } = await snapshots(where)
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = await look(taken, time)
    expect(second).not.toBe(first)
    expect(await Bun.file(join(second as string, 'homePage.tsx')).text()).toContain('second')
  })

  /** The case a per-file hash cannot see: the template's own bytes are identical. */
  test('moves when only a component a template imports changes', async () => {
    const where = site({
      'homePage.tsx': "import './components/layout.tsx'\nexport default () => 'p'\n",
      'components/layout.tsx': view('l1'),
    })
    const { taken, time } = await snapshots(where)
    const first = taken.directory()
    const template = await Bun.file(join(where.sourceDir, 'homePage.tsx')).text()

    writeFileSync(join(where.sourceDir, 'components', 'layout.tsx'), view('l2'))
    const second = await look(taken, time)

    expect(second).not.toBe(first)
    // Unchanged, which is exactly why the tree and not the file is the unit.
    expect(await Bun.file(join(second as string, 'homePage.tsx')).text()).toBe(template)
    expect(await Bun.file(join(second as string, 'components', 'layout.tsx')).text()).toContain(
      'l2',
    )
  })

  test('is the same generation again when a change is reverted', async () => {
    const where = site()
    const { taken, time } = await snapshots(where)
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = await look(taken, time)
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('first'))
    const third = await look(taken, time)

    expect(second).not.toBe(first)
    // Flapping between two versions costs two generations in total, not four.
    expect(third).toBe(first as string)
    expect(taken.status().generations).toBe(2)
  })

  test('ignores a touch that changes no bytes', async () => {
    const where = site()
    const { taken, time } = await snapshots(where)
    const first = taken.directory()
    // A new mtime moves the gate; the content hash does not follow.
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('first'))
    expect(await look(taken, time)).toBe(first as string)
    expect(taken.status().generations).toBe(1)
  })
})

describe('the gate in front of a snapshot', () => {
  test('is not consulted again until its interval has passed', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { gateTtlMs: 5_000 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    expect(await look(taken, time, 1_000)).toBe(first as string)
    expect(await look(taken, time, 5_000)).not.toBe(first as string)
  })

  test('is consulted at once when a write is announced', async () => {
    const where = site()
    const { taken } = await snapshots(where, { gateTtlMs: 60_000 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    taken.announce()
    // No time passed: the announcement is what makes this look.
    taken.directory()
    await taken.settle()
    expect(taken.directory()).not.toBe(first as string)
  })

  test('stops looking eagerly once it reaches the hash it was told about', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { gateTtlMs: 60_000 })

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    taken.announce()
    taken.directory()
    await taken.settle()
    const reached = taken.status().hash as string

    taken.announce(reached)
    taken.directory()
    await taken.settle()
    // Already there, so the window closes and the TTL governs again.
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('third'))
    expect(await look(taken, time, 1_000)).toBe(
      taken.status().hash && (taken.directory() as string),
    )
    expect(await Bun.file(join(taken.directory() as string, 'homePage.tsx')).text()).toContain(
      'second',
    )
  })

  test('is taken when announced with no page asked for, and again until what was announced arrives (story 609)', async () => {
    const where = site()
    const page = join(where.sourceDir, 'homePage.tsx')
    const { taken } = await snapshots(where, { gateTtlMs: 60_000, eagerGateMs: 0 })
    const first = taken.status().hash as string
    const hashOnceTaken = async (not: string) => {
      for (let tries = 0; taken.status().hash === not && tries < 100; tries++) await Bun.sleep(20)
      return taken.status().hash as string
    }

    writeFileSync(page, view('second'))
    taken.announce()
    taken.look()
    const second = await hashOnceTaken(first)
    expect(second).not.toBe(first)

    // Named before its file reaches this disk.
    writeFileSync(page, view('first'))
    expect(await taken.refresh()).toBe(first)
    taken.announce(second)
    taken.look()
    await Bun.sleep(50)
    expect(taken.status().hash).toBe(first)
    writeFileSync(page, view('second'))
    expect(await hashOnceTaken(first)).toBe(second)
  })

  /**
   * A superseded hash must not keep a node eager for ever: it announces one
   * version, another writer lands a different one, and the announced hash is
   * now a state that never existed here.
   */
  test('gives up on a hash that is never reached when the window closes', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { gateTtlMs: 60_000, eagerWindowMs: 30_000 })
    const page = join(where.sourceDir, 'homePage.tsx')
    const marker = async () =>
      await Bun.file(join(taken.directory() as string, 'homePage.tsx')).text()

    // A hash no tree here will ever have: another writer landed a different one.
    taken.announce('a-hash-that-no-tree-here-has')

    // Inside the window every look checks, so this is picked up with no time
    // passing — and it converges on what is really there, not what it was told.
    writeFileSync(page, view('second'))
    taken.directory()
    await taken.settle()
    expect(await marker()).toContain('second')

    time.advance(1_000)
    writeFileSync(page, view('third'))
    taken.directory()
    await taken.settle()
    expect(await marker()).toContain('third')

    // Past the window the node stops looking eagerly, so the TTL governs again
    // and a change inside it is not seen.
    time.advance(30_000)
    const settled = taken.directory()
    writeFileSync(page, view('fourth'))
    expect(await look(taken, time, 1_000)).toBe(settled as string)
    expect(await marker()).toContain('third')

    // And is seen once the TTL has passed, which is the floor it falls back to.
    expect(await look(taken, time, 60_000)).not.toBe(settled as string)
    expect(await marker()).toContain('fourth')
  })
})

describe('the limits on a snapshot', () => {
  test('collapse a burst of writes into one generation, of the latest tree', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { minSwapIntervalMs: 10_000 })

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    await look(taken, time, 1_000)
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('third'))
    await look(taken, time, 1_000)
    // Both writes fell inside the window, so neither has been taken yet.
    expect(taken.status().generations).toBe(1)

    await look(taken, time, 10_000)
    expect(taken.status().generations).toBe(2)
    expect(await Bun.file(join(taken.directory() as string, 'homePage.tsx')).text()).toContain(
      'third',
    )
  })

  /**
   * An editor must see their own save, not the template from ten seconds ago.
   * The floor is there to absorb a flapping sync, which nothing announces.
   */
  test('are skipped for a write this node made, which is not a burst', async () => {
    const where = site()
    const { taken } = await snapshots(where, { minSwapIntervalMs: 10_000 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const hash = await taken.refresh()

    expect(taken.directory()).not.toBe(first as string)
    // The hash reported is the one the write produced, so the node that wrote it
    // can tell the others where to arrive.
    expect(hash).toBe(taken.status().hash as string)
    expect(await Bun.file(join(taken.directory() as string, 'homePage.tsx')).text()).toContain(
      'second',
    )
  })

  test('refuse a tree with too many files, and keep serving the one in use', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { maxFiles: 1 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'second.tsx'), view('second'))
    expect(await look(taken, time)).toBe(first as string)
    expect(taken.status().refused).toContain('over the 1')
    expect(taken.status().frozen).toBe(false)
  })

  test('refuse a tree that is too large, and keep serving the one in use', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { maxBytes: 32 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('x'.repeat(200)))
    expect(await look(taken, time)).toBe(first as string)
    expect(taken.status().refused).toContain('KB a snapshot allows')
  })

  test('freeze at the generation budget rather than growing without end', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { maxGenerations: 2 })

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = await look(taken, time)
    expect(taken.status().generations).toBe(2)

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('third'))
    const frozen = await look(taken, time)

    // The views in use keep serving; the newer tree is refused and said so.
    expect(frozen).toBe(second as string)
    expect(taken.status().frozen).toBe(true)
    expect(taken.status().refused).toContain('restart the node')
  })

  test('still return to a generation already loaded while frozen', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { maxGenerations: 2 })
    const first = taken.directory()

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    await look(taken, time)
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('third'))
    await look(taken, time)
    expect(taken.status().frozen).toBe(true)

    // Back to the first tree: its modules are already in the registry, so this
    // costs nothing and must not be refused.
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('first'))
    expect(await look(taken, time)).toBe(first as string)
  })

  test('leave only the generations worth keeping on disk, once no server can be drawing from them', async () => {
    const where = site()
    const { taken, time } = await snapshots(where, { keep: 1 }, clock(Date.now()))
    for (const marker of ['second', 'third', 'fourth']) {
      writeFileSync(join(where.sourceDir, 'homePage.tsx'), view(marker))
      await look(taken, time)
    }
    expect(readdirSync(where.cacheDir).length).toBe(4)
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('fifth'))
    await look(taken, time, UNUSED_MS + 60_000)
    // The current generation plus the one kept.
    expect(readdirSync(where.cacheDir).length).toBe(2)
  })
})

describe('a snapshot directory', () => {
  test('is cleared at boot of what no server can be using, and never imports a crashed copy', async () => {
    const where = site()
    const left = (name: string, ago: number) => {
      const dir = join(where.cacheDir, name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'homePage.tsx'), view('left behind'))
      const at = (Date.now() - ago) / 1000
      utimesSync(dir, at, at)
    }
    left('.partial-old00000', PARTIAL_MS + 60_000)
    left('.partial-new00000', 60_000)
    left('deadbeefdeadbeef', UNUSED_MS + 60_000)
    left('beefbeefbeefbeef', 60_000)
    left('site', UNUSED_MS + 60_000)
    writeFileSync(join(where.cacheDir, 'place'), '')

    const { taken } = await snapshots(where, { keep: 0 }, clock(Date.now()))
    expect(readdirSync(where.cacheDir).sort()).toEqual(
      [
        '.partial-new00000',
        'beefbeefbeefbeef',
        'place',
        'site',
        taken.status().hash as string,
      ].sort(),
    )
  })

  test('is left as it is by another server that starts, each going on with its own (story 1339)', async () => {
    const where = site()
    const time = clock(Date.now())
    const { taken } = await snapshots(where, {}, time)
    const serving = taken.directory() as string
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('changed before the other starts'))
    const { taken: other } = await snapshots(where, { keep: 0 }, time)
    expect(other.directory()).not.toBe(serving)
    expect(await Bun.file(join(serving, 'homePage.tsx')).text()).toBe(view('first'))

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('changed again'))
    await other.refresh()
    expect(existsSync(join(serving, 'homePage.tsx'))).toBe(true)
    // The first takes the other's generation as its own.
    expect(await look(taken, time)).toBe(other.directory() as string)
  })

  test('keeps what a server with no visitors draws from, as long as it says so', async () => {
    const where = site()
    const time = clock(Date.now())
    const { taken } = await snapshots(where, {}, time)
    const serving = taken.directory() as string
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    time.advance(UNUSED_MS + 60_000)
    taken.mark()
    await snapshots(where, { keep: 0 }, time)
    expect(existsSync(serving)).toBe(true)
    time.advance(UNUSED_MS + 60_000)
    await snapshots(where, { keep: 0 }, time)
    expect(existsSync(serving)).toBe(false)
  })

  test('is made again when it is taken from under a server, though no view changed', async () => {
    const where = site()
    const { taken, time } = await snapshots(where)
    const serving = taken.directory() as string
    rmSync(where.cacheDir, { recursive: true })
    mkdirSync(where.cacheDir, { recursive: true })
    expect(await look(taken, time)).toBe(serving)
    expect(readFileSync(join(serving, 'homePage.tsx'), 'utf8')).toBe(view('first'))
  })

  test('has what an earlier process left of the same views put right before it is used', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'layout.tsx': view('layout') })
    const { taken } = await snapshots(where)
    const dir = taken.directory() as string
    rmSync(join(dir, 'layout.tsx'))
    writeFileSync(join(dir, 'homePage.tsx'), 'as an older release wrote it')
    const { taken: next } = await snapshots(where)
    expect(next.directory()).toBe(dir)
    expect(readFileSync(join(dir, 'layout.tsx'), 'utf8')).toBe(view('layout'))
    expect(readFileSync(join(dir, 'homePage.tsx'), 'utf8')).toBe(view('first'))
  })

  test('what may go from it', () => {
    const now = 10 * UNUSED_MS
    const gone = now - UNUSED_MS
    const [a, b, c, current] = ['a', 'b', 'c', 'd'].map((one) => one.repeat(16)) as [
      string,
      string,
      string,
      string,
    ]
    const cases: Array<[string, Array<[string, number]>, number, string[]]> = [
      ['nothing there', [], 0, []],
      ['the one in use stays, however old', [[current, 0]], 0, []],
      ['one marked lately stays', [[a, gone + 1]], 0, []],
      ['one left alone goes', [[a, gone]], 0, [a]],
      [
        'the newest kept',
        [
          [a, 1],
          [b, 2],
          [c, 3],
        ],
        2,
        [a],
      ],
      [
        'those in use count among the kept',
        [
          [a, 1],
          [b, now],
        ],
        1,
        [a],
      ],
      ['a copy being made stays', [['.partial-a', now - PARTIAL_MS + 1]], 0, []],
      [
        'one never finished goes, and is not one of the kept',
        [['.partial-a', 0]],
        3,
        ['.partial-a'],
      ],
      ['nor is one only tried', [['.trial-a', 0]], 3, ['.trial-a']],
      [
        'what else is there stays, and is not one of the kept',
        [
          ['site', 9],
          [a, 1],
        ],
        1,
        [],
      ],
      [
        'whatever it is',
        [
          ['site', 0],
          ['.git', 0],
          [`${a}0`, 0],
        ],
        0,
        [],
      ],
    ]
    for (const [what, found, keep, goes] of cases)
      expect(
        goesFrom(
          found.map(([name, at]) => ({ name, at })),
          { current, keep, now },
        ),
        what,
      ).toEqual(goes)
  })

  test('is refused inside the views it copies, which would snapshot itself', () => {
    const where = site()
    expect(
      () =>
        new ViewSnapshots({
          sourceDir: where.sourceDir,
          cacheDir: join(where.sourceDir, '.cache'),
        }),
    ).toThrow(/must sit outside/)
  })
})

describe('a new generation (story 528)', () => {
  const inode = (...path: string[]) => statSync(join(...path)).ino

  test('links the files that did not change from the current one, and writes the one that did', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'components/layout.tsx': view('l') })
    const { taken, time } = await snapshots(where)
    const first = taken.directory() as string

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = (await look(taken, time)) as string

    expect(second).not.toBe(first)
    expect(inode(second, 'components', 'layout.tsx')).toBe(inode(first, 'components', 'layout.tsx'))
    expect(inode(second, 'homePage.tsx')).not.toBe(inode(first, 'homePage.tsx'))
    expect(readFileSync(join(second, 'homePage.tsx'), 'utf8')).toContain('second')
    // Never from the views themselves: an edit in place there must not reach a generation.
    expect(inode(first, 'components', 'layout.tsx')).not.toBe(
      inode(where.sourceDir, 'components', 'layout.tsx'),
    )
  })

  test('is named the same whichever files were read, so a revert returns to its hash', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'other.tsx': view('o') })
    const { taken, time } = await snapshots(where)
    const first = taken.status().hash

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    await look(taken, time)
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('first'))
    await look(taken, time)
    expect(taken.status().hash).toBe(first as string)

    // A node reading every file names the same tree the same.
    const fresh = await snapshots({ ...where, cacheDir: join(where.root, 'other-cache') })
    expect(fresh.taken.status().hash).toBe(first as string)
  })

  test('links what a transform wrote with its file, and still hands it to the islands build', async () => {
    const where = site({
      'homePage.tsx': view('first'),
      'client/map.tsx': "'use client'\nexport default () => 'map'\n",
      'deferred/feed.tsx': "'use deferred'\nexport default () => 'feed'\n",
    })
    const builds: string[][] = []
    const time = clock()
    const taken = new ViewSnapshots({
      sourceDir: where.sourceDir,
      cacheDir: where.cacheDir,
      limits: { minSwapIntervalMs: 0 },
      now: time.now,
      link: true,
      transform: (key, bytes) => {
        const text = new TextDecoder().decode(bytes)
        if (text.startsWith("'use client'")) return new TextEncoder().encode('// stub\n')
        if (text.startsWith("'use deferred'"))
          return {
            bytes: new TextEncoder().encode('// placeholder\n'),
            beside: `${key}.source.tsx`,
          }
        return undefined
      },
      beforeSwap: async ({ dir, transformed }) => {
        builds.push(transformed)
        mkdirSync(join(dir, ISLANDS_DIR, 'out'), { recursive: true })
        writeFileSync(join(dir, ISLANDS_DIR, 'react-mount.ts'), 'export {}\n')
        writeFileSync(join(dir, ISLANDS_DIR, 'out', 'manifest.json'), '{}')
      },
    })
    await taken.prepare()
    const first = taken.directory() as string

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = (await look(taken, time)) as string

    expect(builds).toEqual([['client/map.tsx'], ['client/map.tsx']])
    for (const path of [
      ['client', 'map.tsx'],
      [ISLANDS_DIR, 'src', 'client', 'map.tsx'],
      ['deferred', 'feed.tsx'],
      ['deferred', 'feed.tsx.source.tsx'],
    ])
      expect(inode(second, ...path)).toBe(inode(first, ...path))
    expect(readFileSync(join(second, 'client', 'map.tsx'), 'utf8')).toBe('// stub\n')
    // Building the new generation's islands changed nothing the older one serves.
    expect(readFileSync(join(first, 'client', 'map.tsx'), 'utf8')).toBe('// stub\n')
    expect(readFileSync(join(first, ISLANDS_DIR, 'out', 'manifest.json'), 'utf8')).toBe('{}')
    // What a generation builds for itself is its own, never shared with the one before.
    expect(inode(second, ISLANDS_DIR, 'react-mount.ts')).not.toBe(
      inode(first, ISLANDS_DIR, 'react-mount.ts'),
    )
    expect(inode(second, ISLANDS_DIR, 'out', 'manifest.json')).not.toBe(
      inode(first, ISLANDS_DIR, 'out', 'manifest.json'),
    )
  })

  test('stays whole when the generation it linked from is evicted', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'layout.tsx': view('kept') })
    const { taken, time } = await snapshots(where, { keep: 0 }, clock(Date.now()))
    const first = taken.directory() as string

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = (await look(taken, time)) as string
    time.advance(UNUSED_MS + 60_000)
    taken.mark()
    await snapshots(where, { keep: 0 }, time)

    expect(existsSync(first)).toBe(false)
    expect(readFileSync(join(second, 'layout.tsx'), 'utf8')).toContain('kept')
  })

  test('reads every file in the first generation a node takes', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'layout.tsx': view('l') })
    await snapshots(where)
    const { taken } = await snapshots(where)
    expect(statSync(join(taken.directory() as string, 'layout.tsx')).nlink).toBe(1)
  })

  test('copies the files that did not change where it does not link, as on macOS', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'layout.tsx': view('kept') })
    const time = clock()
    const taken = new ViewSnapshots({
      sourceDir: where.sourceDir,
      cacheDir: where.cacheDir,
      limits: { minSwapIntervalMs: 0 },
      now: time.now,
      link: false,
    })
    await taken.prepare()
    const first = taken.directory() as string
    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = (await look(taken, time)) as string

    expect(second).not.toBe(first)
    expect(inode(second, 'layout.tsx')).not.toBe(inode(first, 'layout.tsx'))
    expect(readFileSync(join(second, 'layout.tsx'), 'utf8')).toContain('kept')
  })

  test('reads a file afresh when its copy in the current generation is gone', async () => {
    const where = site({ 'homePage.tsx': view('first'), 'layout.tsx': view('l') })
    const problems: string[] = []
    const time = clock()
    const taken = new ViewSnapshots({
      sourceDir: where.sourceDir,
      cacheDir: where.cacheDir,
      limits: { minSwapIntervalMs: 0 },
      now: time.now,
      link: true,
      onProblem: (message) => problems.push(message),
    })
    await taken.prepare()
    rmSync(join(taken.directory() as string, 'layout.tsx'))

    writeFileSync(join(where.sourceDir, 'homePage.tsx'), view('second'))
    const second = (await look(taken, time)) as string
    expect(readFileSync(join(second, 'layout.tsx'), 'utf8')).toContain("'l'")
    expect(problems).toEqual([])
  })
})
