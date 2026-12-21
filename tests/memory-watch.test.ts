/**
 * Story 699: a site short of memory gives up what can wait, in order, says so, and restarts itself
 * only where that would help. The memory and the clock are given to it here.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMemoryWatch, loadConfig, type MemoryWatchOptions } from '@crombolo/server'
import {
  containerMemory,
  residentOf,
  workspaceProcessShare,
} from '../packages/server/src/memory-limit.ts'

const MB = 1024 * 1024
const MINUTE = 60_000

/** A watch on a 1,000 MB site: warned at 800, shedding at 900. `gives` is what each step frees. */
function watched(
  options: Partial<MemoryWatchOptions> = {},
  gives: { free?: number; previews?: number[]; extensions?: number[] } = {},
) {
  const site = { mb: 100, at: 1_000_000 }
  const did: string[] = []
  const events: string[] = []
  const take = (what: string, left: number[] | undefined) => async () => {
    const freed = left?.shift()
    if (freed === undefined) return false
    did.push(what)
    site.mb -= freed
    return true
  }
  const watch = createMemoryWatch({
    limitMb: 1000,
    warnPercent: 80,
    shedPercent: 90,
    supervised: true,
    restartAfterMs: 5 * MINUTE,
    restartEveryMs: 60 * MINUTE,
    used: () => site.mb * MB,
    pause: (off) => did.push(off ? 'pause' : 'resume'),
    free: () => {
      did.push('free')
      site.mb -= gives.free ?? 0
    },
    giveUp: [take('preview', gives.previews), take('extension', gives.extensions)],
    claimRestart: async () => true,
    restart: () => did.push('restart'),
    announce: async (event) => {
      events.push(event)
    },
    now: () => site.at,
    ...options,
  })
  return {
    site,
    did,
    events,
    watch,
    state: () => watch.report().state,
    /** Holds `mb` for `minutes`, looked at every five seconds. */
    async at(mb: number, minutes = 0) {
      const until = site.at + minutes * MINUTE
      do {
        site.mb = mb
        await watch.check()
        site.at += 5_000
      } while (site.at <= until)
    },
  }
}

describe('the thresholds', () => {
  test('warn at 80% and shed at 90%, each a step of its own', async () => {
    const { at, state, did, events } = watched()
    await at(799)
    expect(state()).toBe('ok')
    await at(800)
    expect(state()).toBe('close')
    await at(899)
    expect(state()).toBe('close')
    expect(did).toEqual([])
    expect(events).toEqual([])
    await at(900)
    expect(state()).toBe('short')
    expect(events).toEqual(['short'])
  })

  test('come back after a minute under the warning, not before and not between the two', async () => {
    const { at, state, did, events, watch } = watched()
    await at(950)
    expect(watch.report().paused).toEqual(['previews', 'background jobs'])
    await at(850, 5)
    expect(state()).toBe('short')
    await at(700, 0.9)
    await at(810)
    await at(700, 0.9)
    expect(state()).toBe('short')
    expect(did).not.toContain('resume')
    await at(700, 0.3)
    expect(state()).toBe('ok')
    expect(did.at(-1)).toBe('resume')
    expect(watch.report().paused).toEqual([])
    expect(events).toEqual(['short', 'recovered'])
  })

  test('being close comes and goes with nothing given up and nobody called', async () => {
    const { at, state, did, events } = watched()
    await at(850, 10)
    expect(state()).toBe('close')
    await at(700, 1.1)
    expect(state()).toBe('ok')
    expect([did, events]).toEqual([[], []])
  })

  test('a warning set above the shed threshold is that threshold', async () => {
    const { at, state } = watched({ warnPercent: 99 })
    await at(899)
    expect(state()).toBe('ok')
    await at(900)
    expect(state()).toBe('short')
  })
})

describe('what is given up', () => {
  test('goes in order, one at a time, and no further than it must', async () => {
    const enough = watched({}, { free: 100, previews: [50], extensions: [50] })
    await enough.at(950)
    expect(enough.did).toEqual(['pause', 'free'])

    const previews = watched({}, { free: 10, previews: [20, 60, 60], extensions: [50] })
    await previews.at(950)
    expect(previews.did).toEqual(['pause', 'free', 'preview', 'preview'])

    const all = watched({}, { free: 10, previews: [10], extensions: [10, 10] })
    await all.at(980)
    expect(all.did).toEqual(['pause', 'free', 'preview', 'extension', 'extension'])
  })

  test('goes on while it is over, freeing at most twice a minute', async () => {
    const { at, did } = watched()
    await at(950, 2)
    expect(did.filter((what) => what === 'free')).toHaveLength(5)
    expect(did.filter((what) => what === 'pause')).toHaveLength(1)
  })

  test('is announced with what it held as it became short', async () => {
    const said: number[] = []
    const { at } = watched(
      { announce: async (_event, report) => void said.push(report.usedMb) },
      { free: 300 },
    )
    await at(950)
    expect(said).toEqual([950])
  })
})

describe('the restart', () => {
  /** A site that has run for an hour, and is then over for as long as asked. */
  const after = async (options: Partial<MemoryWatchOptions>, minutes: number) => {
    const site = watched(options)
    await site.at(100, 60)
    await site.at(950, minutes)
    return site
  }

  test('comes once, after five minutes over with all given up', async () => {
    const early = await after({}, 4.8)
    expect(early.did).not.toContain('restart')
    const { did, events, at } = await after({}, 5.2)
    expect(did.filter((what) => what === 'restart')).toHaveLength(1)
    expect(events).toEqual(['short', 'restart'])
    // Leaving, it looks at nothing more.
    await at(950, 10)
    expect(did.filter((what) => what === 'restart')).toHaveLength(1)
  })

  test('is counted from when it was last under the shed threshold', async () => {
    const { at, did } = await after({}, 4)
    await at(850)
    await at(950, 4)
    expect(did).not.toContain('restart')
  })

  test('never comes where no supervisor is named, nor is it held back', async () => {
    const { did, events, state } = await after({ supervised: false }, 120)
    expect(did).not.toContain('restart')
    expect(events).toEqual(['short'])
    expect(state()).toBe('short')
  })

  test('is held back when it was over within five minutes of starting, until it recovers', async () => {
    const { at, did, events, state } = watched()
    await at(100, 4)
    await at(950, 180)
    expect(state()).toBe('held')
    expect(did).not.toContain('restart')
    expect(events).toEqual(['short', 'held'])
    await at(100, 1.2)
    expect(events).toEqual(['short', 'held', 'recovered'])
    await at(950, 5.2)
    expect(did.at(-1)).toBe('restart')
  })

  test('is held back within an hour of the last, and comes once the hour is up', async () => {
    let turn = false
    let asked = 0
    const { at, did, events, state } = await after(
      {
        claimRestart: async () => {
          asked++
          return turn
        },
      },
      15,
    )
    expect(state()).toBe('held')
    expect(events).toEqual(['short', 'held'])
    expect(asked).toBeLessThanOrEqual(11)
    turn = true
    await at(950, 1.2)
    expect(did.at(-1)).toBe('restart')
    expect(events).toEqual(['short', 'held', 'restart'])
  })

  test('waits for what has been in hand for long', async () => {
    let busy = true
    const { at, did, state } = await after({ busy: () => busy }, 20)
    expect(did).not.toContain('restart')
    expect(state()).toBe('short')
    busy = false
    await at(950)
    expect(did.at(-1)).toBe('restart')
  })
})

describe('reading the memory', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const group = (files: Record<string, string>) => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'cgroup-'))
    dirs.push(root)
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), `${text}\n`)
    }
    return root
  }
  const MACHINE = 8192 * MB
  const stat = `anon 1\ninactive_file ${30 * MB}\nactive_file ${20 * MB}\nslab_reclaimable ${10 * MB}`

  test("is the container's limit, and what it holds less what the kernel can take back", () => {
    const files = {
      'memory.max': `${512 * MB}`,
      'memory.current': `${400 * MB}`,
      'memory.stat': stat,
    }
    const found = containerMemory(group(files), '0::/', MACHINE)
    expect(found?.limitMb).toBe(512)
    expect(found?.held()).toBe(340 * MB)
    // A service's own group, on the machine itself.
    const service = Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`system.slice/site.service/${name}`, text]),
    )
    expect(containerMemory(group(service), '0::/system.slice/site.service', MACHINE)?.held()).toBe(
      340 * MB,
    )
  })

  test('is read from version 1 of the control groups too', () => {
    const root = group({
      'memory/docker/a/memory.limit_in_bytes': `${512 * MB}`,
      'memory/docker/a/memory.usage_in_bytes': `${400 * MB}`,
      'memory/docker/a/memory.stat': `total_inactive_file ${30 * MB}\ntotal_active_file ${20 * MB}`,
    })
    const found = containerMemory(root, '4:cpu,memory:/docker/a\n1:name=systemd:/x', MACHINE)
    expect([found?.limitMb, found?.held()]).toEqual([512, 350 * MB])
  })

  test('is not known where nothing limits it, or the limit is past what the machine has', () => {
    expect(containerMemory(group({}), undefined, MACHINE)).toBeUndefined()
    expect(containerMemory(group({ 'memory.max': 'max' }), '0::/', MACHINE)).toBeUndefined()
    expect(
      containerMemory(
        group({ 'memory/memory.limit_in_bytes': '9223372036854771712' }),
        '4:memory:/',
        MACHINE,
      ),
    ).toBeUndefined()
  })

  test('counts the processes it started', async () => {
    expect(await residentOf([process.pid])).toBeGreaterThan(10 * MB)
    expect(await residentOf([])).toBe(0)
  })
})

describe("the workspaces' share", () => {
  test('is half of the limit between them, and as before with none known', () => {
    expect(workspaceProcessShare(undefined)).toEqual({ processes: 10, memoryMb: 1024 })
    expect(workspaceProcessShare(256)).toEqual({ processes: 1, memoryMb: 192 })
    expect(workspaceProcessShare(512)).toEqual({ processes: 1, memoryMb: 256 })
    expect(workspaceProcessShare(1024)).toEqual({ processes: 2, memoryMb: 256 })
    expect(workspaceProcessShare(4096)).toEqual({ processes: 10, memoryMb: 204 })
    expect(workspaceProcessShare(65_536)).toEqual({ processes: 10, memoryMb: 1024 })
  })

  test("is the default where a setting gives the limit, and never over an operator's own", () => {
    const names = [
      'CROMBOLO_MEMORY_LIMIT_MB',
      'CROMBOLO_WORKSPACE_PROCESSES',
      'CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB',
      'CROMBOLO_SUPERVISED',
    ]
    const saved = names.map((name) => [name, Bun.env[name]] as const)
    const shown = () => {
      const { memory, workspaceProcesses, workspaceProcessMemoryMb } = loadConfig()
      return [memory.limitMb, workspaceProcesses, workspaceProcessMemoryMb, memory.supervised]
    }
    try {
      for (const name of names) delete Bun.env[name]
      expect(shown()).toEqual([undefined, 10, 1024, false])
      Bun.env.CROMBOLO_MEMORY_LIMIT_MB = '512'
      Bun.env.CROMBOLO_SUPERVISED = 'true'
      expect(shown()).toEqual([512, 1, 256, true])
      Bun.env.CROMBOLO_WORKSPACE_PROCESSES = '4'
      Bun.env.CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB = '700'
      expect(shown()).toEqual([512, 4, 700, true])
    } finally {
      for (const [name, value] of saved)
        if (value === undefined) delete Bun.env[name]
        else Bun.env[name] = value
    }
  })
})
