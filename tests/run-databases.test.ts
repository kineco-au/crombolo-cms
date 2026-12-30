/** Story 1160: a test run on Postgres leaves no database behind. */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'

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

describe.skipIf(dialectUnderTest !== 'postgres')('the databases of a run', () => {
  test.each([
    ['ends', 0],
    ['fails', 1],
    ['killed', 1],
  ] as const)('are gone once it %s', async (how, code) => {
    const { child, output, databases } = run(how)
    const names = await databases()
    expect(await child.exited, (await output).join('')).toBe(code)
    expect(await standing(names)).toEqual([])
  }, 60_000)

  test('are gone once it is stopped with ctrl-C, and a run that ends beside it leaves them', async () => {
    const stopped = run('waits')
    const names = await stopped.databases()
    const beside = run('ends')
    await beside.databases()
    expect(await beside.child.exited).toBe(0)
    expect(await standing(names)).toHaveLength(4)
    stopped.child.kill('SIGINT')
    await stopped.child.exited
    expect(await standing(names)).toEqual([])
  }, 90_000)
})
