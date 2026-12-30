/** Story 1160: a test run on Postgres leaves no database behind. */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { databaseOf, isOfRun, isRun, isStale, newRun } from './support/run-databases.ts'

const FILES = ['./tests/fixtures/run-databases-one.ts', './tests/fixtures/run-databases-two.ts']

const dirs: string[] = []
const made: string[] = []

async function onServer<T>(work: (sql: Bun.SQL) => Promise<T>): Promise<T> {
  const sql = new Bun.SQL({ url: Bun.env.CROMBOLO_POSTGRES_URL as string, max: 1 })
  try {
    return await work(sql)
  } finally {
    await sql.close()
  }
}

/** The databases on the server that begin with one of these names. */
const standing = (names: readonly string[]) =>
  onServer(async (sql) => {
    const all = (await sql.unsafe('SELECT datname FROM pg_database')) as { datname: string }[]
    return all
      .map((row) => row.datname)
      .filter((name) => names.some((own) => name.startsWith(own)))
      .sort()
  })

afterAll(async () => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  if (made.length === 0) return
  const left = await standing(made)
  await onServer(async (sql) => {
    for (const name of left) await sql.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  })
}, 60_000)

/** A run of the two files, a process each, whose databases are named as each has made its own. */
function run(how: 'ends' | 'fails' | 'killed' | 'waits') {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-run-databases-'))
  dirs.push(dir)
  const child = Bun.spawn(['bun', 'run', 'scripts/test-parallel.ts', ...FILES], {
    cwd: ROOT,
    env: {
      ...process.env,
      CROMBOLO_TEST_SHARDS: '2',
      RUN_DATABASES_CASE: how,
      RUN_DATABASES_DIR: dir,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  /** The database of each process, once both have left one beside it. */
  const databases = async () => {
    while (readdirSync(dir).length < FILES.length && child.exitCode === null) await Bun.sleep(50)
    const names = readdirSync(dir)
    expect(names).toHaveLength(FILES.length)
    made.push(...names)
    return names
  }
  return { child, output, databases }
}

describe('which databases are dropped, by name', () => {
  const NOW = 1_798_700_000
  const run = '1798699000_0a1b2c3d'
  const own = `crombolo_test_${run}`

  test('a run has its own, its processes’ and what was made beside them', () => {
    for (const name of [own, `${own}_0`, `${own}_12_start_0a1b2c3d_4e5f6a7b`, `${own}_beside2`])
      expect(isOfRun(name, run), name).toBe(true)
    expect(isOfRun(`${own}_1_start`, `${run}_1`)).toBe(true)
    // Another process of the run, whose number begins the same.
    expect(isOfRun(`${own}_12`, `${run}_1`)).toBe(false)
    expect(isOfRun(own, `${run}_1`)).toBe(false)
  })

  test('another run’s, a site’s own and a word that is no run take none', () => {
    for (const name of [
      'crombolo_test_1798699000_0a1b2c3e',
      `${own}e`,
      `x${own}`,
      `${own}"; DROP`,
      'crombolo_test',
      'crombolo',
      'postgres',
      'template1',
      'crombolo_types_0a1b2c3d',
      `shop_${run}`,
    ])
      expect(isOfRun(name, run), name).toBe(false)
    for (const word of ['', '1798699000', '1798699000_', '1798699000_0a1b', `${run}_`])
      expect(isOfRun(own, word), word).toBe(false)
  })

  test('six hours on, a killed run’s are stale, whatever follows the id', () => {
    const at = (hours: number, after = '') => `crombolo_test_${NOW - hours * 3600}_0a1b2c3d${after}`
    for (const after of ['', '_3', '_start_0a1b2c3d', '_2_start_0a1b2c3d_4e5f6a7b', '_beside']) {
      expect(isStale(at(7, after), NOW), after).toBe(true)
      expect(isStale(at(5, after), NOW), after).toBe(false)
    }
    for (const name of [
      'crombolo',
      'crombolo_test',
      'crombolo_types_0a1b2c3d',
      `shop_${NOW - 90_000}_0a1b2c3d`,
      `crombolo_${NOW - 90_000}_0a1b2c3d`,
      `crombolo_test_${NOW - 90_000}`,
      `crombolo_test_${NOW - 90_000}_orders`,
    ])
      expect(isStale(name, NOW), name).toBe(false)
  })

  test('a run’s name is one, and the longest made from it fits in Postgres’s 63 letters', () => {
    const made = newRun()
    expect(isRun(made)).toBe(true)
    expect(isRun(`${made}_11`)).toBe(true)
    expect(`${databaseOf(`${made}_11`)}_start_0a1b2c3d_4e5f6a7b`.length).toBeLessThanOrEqual(63)
  })
})

describe.skipIf(dialectUnderTest !== 'postgres')('the databases of a run', () => {
  test.each([
    ['ends', 0],
    ['fails', 1],
    ['killed', 1],
  ] as const)(
    'are gone, whichever way it ends: %s',
    async (how, code) => {
      const { child, output, databases } = run(how)
      const names = await databases()
      expect(await child.exited, (await output).join('')).toBe(code)
      expect(await standing(names)).toEqual([])
    },
    60_000,
  )

  test('are gone once it is stopped with ctrl-C, and a run that ends beside it leaves them', async () => {
    const stopped = run('waits')
    const names = await stopped.databases()
    const beside = run('ends')
    await beside.databases()
    expect(await beside.child.exited).toBe(0)
    expect(await standing(names)).toHaveLength(4)
    stopped.child.kill('SIGINT')
    expect(await stopped.child.exited).toBe(130)
    expect(await standing(names)).toEqual([])
  }, 90_000)

  test('left by a run killed six hours ago are dropped by the next, and a newer one’s stay', async () => {
    const id = crypto.randomUUID().slice(0, 8)
    const now = Math.floor(Date.now() / 1000)
    const old = databaseOf(`${now - 7 * 3600}_${id}`)
    const newer = databaseOf(`${now - 5 * 3600}_${id}`)
    made.push(old, newer)
    await onServer(async (sql) => {
      for (const name of [old, `${old}_1_start_${id}`, `${old}_beside`, `${newer}_start_${id}`])
        await sql.unsafe(`CREATE DATABASE "${name}"`)
    })
    const next = run('ends')
    await next.databases()
    expect(await next.child.exited).toBe(0)
    expect(await standing([old, newer])).toEqual([`${newer}_start_${id}`])
  }, 60_000)
})
