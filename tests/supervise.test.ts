/** What `crombolo start` supervises with, and how its server's heap is sized (story 698). */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { remoteOutcome } from '../packages/cli/src/support/restart.ts'
import {
  CHILD_ENV,
  heapSizing,
  stopsFirst,
  supervisesAlone,
} from '../packages/cli/src/support/supervise.ts'

const MB = 1024 * 1024

describe('a start that only supervises', () => {
  afterEach(() => {
    delete Bun.env[CHILD_ENV]
  })

  test('is every start but one that makes the site first', () => {
    expect(supervisesAlone(['start'])).toBe(true)
    expect(supervisesAlone(['start', '--bundle', '.', '--publish'])).toBe(true)
    expect(supervisesAlone(['start', '--from', 'site.tgz'])).toBe(false)
    expect(supervisesAlone(['start', '--from=site.tgz'])).toBe(false)
    expect(supervisesAlone(['restart'])).toBe(false)
    expect(supervisesAlone([])).toBe(false)
  })

  test('is not the server it supervises', () => {
    Bun.env[CHILD_ENV] = '1'
    expect(supervisesAlone(['start'])).toBe(false)
  })
})

describe('crombolo restart (story 814)', () => {
  test('never loads the server, which it runs beside on a small instance', () => {
    const command = join(import.meta.dir, '../packages/cli/src/commands/restart.ts')
    const probe = Bun.spawnSync([
      'bun',
      '-e',
      `await import(${JSON.stringify(command)}); console.log(JSON.stringify(Object.keys(require.cache)))`,
    ])
    const loaded = JSON.parse(probe.stdout.toString()) as string[]
    expect(loaded.some((file) => file.endsWith('/packages/cli/src/support/restart.ts'))).toBe(true)
    expect(loaded.filter((file) => file.endsWith('/packages/server/src/index.ts'))).toEqual([])
    expect(loaded.filter((file) => file.endsWith('/packages/server/src/server.ts'))).toEqual([])
  })
})

describe("a small instance's server", () => {
  test('has its heap sized for half the memory there is', () => {
    expect(heapSizing(512 * MB, {})).toEqual({ BUN_JSC_forceRAMSize: String(256 * MB) })
    expect(heapSizing(1_024 * MB, {})).toEqual({ BUN_JSC_forceRAMSize: String(512 * MB) })
  })

  test('is left to the runtime on a larger one, where no memory is known, or where it is set', () => {
    expect(heapSizing(1_025 * MB, {})).toEqual({})
    expect(heapSizing(0, {})).toEqual({})
    expect(heapSizing(512 * MB, { BUN_JSC_forceRAMSize: '1' })).toEqual({})
  })
})

describe('a restart (story 718)', () => {
  const machine = 16_384 * MB

  test('stops the old server first where a gigabyte or less has no room for two', () => {
    expect(stopsFirst(512 * MB, {}, machine)).toBe(true)
    expect(stopsFirst(1_024 * MB, {}, machine)).toBe(true)
    expect(stopsFirst(1_025 * MB, {}, machine)).toBe(false)
  })

  test('goes by the limit the site is told where its container has none, and swaps with neither', () => {
    expect(stopsFirst(0, { CROMBOLO_MEMORY_LIMIT_MB: '1024' }, machine)).toBe(true)
    expect(stopsFirst(machine, { CROMBOLO_MEMORY_LIMIT_MB: '512' }, machine)).toBe(true)
    expect(stopsFirst(0, { CROMBOLO_MEMORY_LIMIT_MB: '2048' }, machine)).toBe(false)
    expect(stopsFirst(2_048 * MB, { CROMBOLO_MEMORY_LIMIT_MB: '512' }, machine)).toBe(false)
    expect(stopsFirst(0, {}, machine)).toBe(false)
    expect(stopsFirst(machine, {}, machine)).toBe(false)
  })
})

describe('a remote restarted by a server that stops for it (story 718)', () => {
  const since = Date.parse('2026-12-21T10:00:00Z')
  const last = (at: string, ok: boolean, reason?: string) =>
    Response.json({ last: { at, ok, reason: reason ?? null } })

  test('is asked again until the restart since then has ended', async () => {
    const answers = [
      () => last('2026-12-21T09:00:00Z', false, 'an earlier one'),
      () => Promise.reject(new Error('refused')),
      () => new Response('', { status: 502 }),
      () => last('2026-12-21T10:00:02Z', true),
    ]
    const ask = async () => (answers.shift() as () => Response | Promise<Response>)()
    expect(await remoteOutcome(ask, since, 5_000, 1)).toEqual({ ok: true })
    expect(answers).toEqual([])
  })

  test('says why the new server failed, and when nothing answers', async () => {
    const failed = async () => last('2026-12-21T10:00:02Z', false, 'broken on purpose')
    expect(await remoteOutcome(failed, since, 5_000, 1)).toEqual({
      ok: false,
      reason: 'broken on purpose',
    })
    const gone = () => Promise.reject(new Error('refused'))
    expect(await remoteOutcome(gone, since, 20, 1)).toMatchObject({ ok: false, stopped: true })
  })
})
