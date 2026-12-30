/**
 * Leaves a database beside its run's, as a file that stops half way does, and says which run it
 * was. Run by `tests/run-databases.test.ts`, twice over for two processes; not a test file.
 */
import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

test('a database is left', async () => {
  const url = Bun.env.CROMBOLO_POSTGRES_URL as string
  const own = new URL(url).pathname.slice(1)
  const sql = new Bun.SQL({ url, max: 1 })
  await sql.unsafe(`CREATE DATABASE "${own}_start"`)
  await sql.close()
  writeFileSync(join(Bun.env.RUN_DATABASES_DIR as string, own), '')
  if (Bun.env.RUN_DATABASES_CASE === 'killed') process.kill(process.pid, 'SIGKILL')
  if (Bun.env.RUN_DATABASES_CASE === 'waits') await Bun.sleep(100_000)
  expect(Bun.env.RUN_DATABASES_CASE).not.toBe('fails')
}, 120_000)
